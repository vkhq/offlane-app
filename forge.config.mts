import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { MakerDeb } from '@electron-forge/maker-deb';
import { MakerRpm } from '@electron-forge/maker-rpm';
import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
import { WebpackPlugin } from '@electron-forge/plugin-webpack';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

import { chmod, cp, lstat, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { brand } from 'offlane-core/shared/brand';
import { URL_SCHEME } from './src/main/deepLink';
import { CORE_AGENT_PLIST } from './src/main/loginItem';
import {
  fetchNativeLauncher,
  nativeLauncherOverride,
  nativeLauncherPinOf,
  nativeLauncherSigning,
  placeNativeLauncher,
  teamOf,
} from './src/build/nativeLauncher';
import {
  builtShortcutsExtension,
  inShortcutsExtension,
  placeShortcutsExtension,
  signShortcutsExtension,
} from './src/build/shortcutsExtension';
import { ASAR_UNPACK } from './src/build/asarUnpack';
import { writeBuildCommit } from './src/build/buildCommit';
import { FOLDER_REASONS, PRIVACY_REASONS } from './src/build/privacyReasons';
import { usageConfigResources } from './src/build/usageConfig';
import { contentSecurityPolicy } from './src/shared/csp';
import { coreDist, mainConfig } from './webpack.main.config';
import { preloadConfig, rendererConfig } from './webpack.renderer.config';

/**
 * The packages the core loads at run time, which its build leaves out:
 * sharp, what it depends on, and its prebuilt native parts for the
 * platform and architecture being packaged, which npm installs only for the
 * machine it runs on. The PDF engine and the fonts it writes in come built
 * with the core (.webpack/core). Without them, packaging stops rather than
 * making an app whose image or PDF tools can't start.
 */
async function runtimePackages(platform: string, arch: string) {
  const found = new Set<string>();
  const visit = async (name: string, fix: string) => {
    if (found.has(name)) return;
    let manifest: { dependencies?: Record<string, string> };
    try {
      manifest = JSON.parse(
        await readFile(path.join('node_modules', name, 'package.json'), 'utf8'),
      );
    } catch {
      throw new Error(
        `${name} isn't installed for ${platform}-${arch}: run ${fix}, then package again.`,
      );
    }
    found.add(name);
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      await visit(dependency, fix);
    }
  };
  const sharp = `npm install --os=${platform} --cpu=${arch} sharp`;
  await visit('sharp', sharp);
  await visit(`@img/sharp-${platform}-${arch}`, sharp);
  await visit(`@img/sharp-libvips-${platform}-${arch}`, sharp);
  return [...found];
}

// Signing and notarizing run only when the credentials are in the
// environment, so local builds stay unsigned. Notarizing takes a profile
// stored with `xcrun notarytool store-credentials` (APPLE_KEYCHAIN_PROFILE),
// or an Apple ID and an app-specific password.
const identity = process.env.APPLE_SIGNING_IDENTITY;
const keychainProfile = process.env.APPLE_KEYCHAIN_PROFILE;
// On GitHub's runners, an App Store Connect API key: APPLE_API_KEY names
// its .p8 file (see .github/workflows/build.yml).
const notarize = keychainProfile
  ? { keychainProfile }
  : process.env.APPLE_API_KEY &&
      process.env.APPLE_API_KEY_ID &&
      process.env.APPLE_API_ISSUER
    ? {
        appleApiKey: process.env.APPLE_API_KEY,
        appleApiKeyId: process.env.APPLE_API_KEY_ID,
        appleApiIssuer: process.env.APPLE_API_ISSUER,
      }
    : process.env.APPLE_ID &&
        process.env.APPLE_APP_SPECIFIC_PASSWORD &&
        process.env.APPLE_TEAM_ID
      ? {
          appleId: process.env.APPLE_ID,
          appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
          teamId: process.env.APPLE_TEAM_ID,
        }
      : undefined;
// The team the app is signed for, which the native launcher's requirement
// names. Known before packaging starts, so a build that can't say it stops
// before anything is signed.
const team = identity ? teamOf(identity, process.env.APPLE_TEAM_ID) : null;

/** Where the native launcher's release is kept once fetched. */
const NATIVE_LAUNCHER_CACHE = path.join(
  'node_modules',
  '.cache',
  'offlane-launcher',
);

const config: ForgeConfig = {
  packagerConfig: {
    // sharp and its libvips stay outside the archive, and so do the core's
    // PDF engine, fonts and native parts (see src/build/asarUnpack.ts).
    // AutoUnpackNativesPlugin adds every .node too.
    asar: { unpack: ASAR_UNPACK },
    // Permanent once released: see offlane-core/shared/brand.ts.
    appBundleId: brand.appBundleId,
    // Links into the app (offlane://…): macOS learns from Info.plist that
    // Offlane opens them. See src/main/deepLink.ts.
    protocols: [{ name: brand.productName, schemes: [URL_SCHEME] }],
    // assets/brand/icon.icns on macOS, icon.ico on Windows; made from the
    // logo by `npm run icons`.
    icon: 'assets/brand/icon',
    // Why Offlane asks for what macOS guards: the microphone, calendars,
    // reminders and the rest (see src/build/privacyReasons.ts).
    extendInfo: {
      ...PRIVACY_REASONS,
      // What can be dropped on the Dock icon, or opened with Offlane from
      // Finder. Alternate, so it never becomes what opens them by default.
      CFBundleDocumentTypes: [
        ['Video', 'public.movie'],
        ['Audio', 'public.audio'],
        ['Image', 'public.image'],
        ['PDF', 'com.adobe.pdf'],
        ['Folder', 'public.folder'],
      ].map(([name, type]) => ({
        CFBundleTypeName: name,
        CFBundleTypeRole: 'Viewer',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: [type],
      })),
    },
    // The helpers that run the app's other processes, the file index's
    // among them: the folder reasons above, for when macOS asks for one.
    extendHelperInfo: FOLDER_REASONS,
    // The GPL text travels with every build, at Resources/LICENSE (macOS)
    // or resources/LICENSE (Windows, Linux), and beside it the licences of
    // what the app is built with.
    // With them, the launcher's menu bar icon.
    extraResource: [
      'LICENSE',
      'THIRD-PARTY-NOTICES.md',
      'assets/brand/trayTemplate.png',
      'assets/brand/trayTemplate@2x.png',
      // The Mac helper, built with the core, signed with the rest of the
      // app, at Resources/offlane-helper, where the core looks for it.
      path.join(coreDist, 'native', 'offlane-helper'),
      // Where usage data goes, at Resources/usage.json: only in a build
      // whose workflow wrote the file. Without it the app never sends any.
      ...usageConfigResources(),
    ],
    // The only program bundled is the small Mac helper above; otherwise only
    // small native parts (the launcher's, from src/main/launcher/native_modules
    // and the core's build) and sharp's libvips for the image tools (see
    // hooks below): FFmpeg comes as a toolkit, downloaded on demand into the
    // user's data folder by the core. yt-dlp is never shipped or downloaded;
    // the app uses one only if the person installed it themselves.
    osxSign: identity
      ? {
          identity,
          // The extension for Shortcuts is signed whole as it is packaged
          // (see hooks below); signing its program again would break it.
          ignore: inShortcutsExtension,
          // The native launcher, and its program, are signed as itself
          // (before the app, as everything inside it is). The app gets its
          // own entitlements, the Mac helper its own, and every other binary
          // the inherited set.
          optionsForFile: (filePath) =>
            (team && nativeLauncherSigning(filePath, team)) || {
              hardenedRuntime: true,
              entitlements: filePath.endsWith('.app')
                ? 'build/entitlements.mac.plist'
                : path.basename(filePath) === 'offlane-helper'
                  ? 'build/entitlements.mac.helper.plist'
                  : 'build/entitlements.mac.inherit.plist',
            },
        }
      : undefined,
    osxNotarize: identity ? notarize : undefined,
  },
  rebuildConfig: {},
  hooks: {
    // The helper must be runnable where it is copied from: npm unpacks the
    // package's files without their execute bit.
    prePackage: async () => {
      // `npm run dev` links node_modules/offlane-core to a checkout while it
      // runs; a package is only ever made from the released core.
      if (
        (
          await lstat(path.join('node_modules', 'offlane-core'))
        ).isSymbolicLink()
      ) {
        throw new Error(
          'node_modules/offlane-core links to a checkout of the core (left by npm run dev): run npm ci, then package again.',
        );
      }
      await chmod(path.join(coreDist, 'native', 'offlane-helper'), 0o755);
    },
    // The webpack plugin packs only its own build; the packages the core
    // loads at run time are copied in beside it, once the packager has
    // pruned node_modules, so nothing prunes them. The helper's copy in the
    // core's folder goes: a packaged core runs the one in Resources, signed
    // there.
    packageAfterPrune: async (
      _config,
      buildPath,
      _electron,
      platform,
      arch,
    ) => {
      await rm(
        path.join(buildPath, '.webpack', 'core', 'native', 'offlane-helper'),
        { force: true },
      );
      // The core's launch agent, for Start at Login: in the bundle's
      // Contents/Library/LaunchAgents, where macOS looks for an agent the
      // app registers, and sealed by the app's signature, which comes
      // after this. buildPath is Contents/Resources/app.
      if (platform === 'darwin') {
        const agents = path.resolve(
          buildPath,
          '..',
          '..',
          'Library',
          'LaunchAgents',
        );
        await mkdir(agents, { recursive: true });
        await cp(
          path.join('build', CORE_AGENT_PLIST),
          path.join(agents, CORE_AGENT_PLIST),
        );
        // The commit this build is made from, where the build knows it
        // (GitHub's does), at Contents/Resources/build.json: Settings ›
        // About says it after the version. Written before signing, which
        // seals it; a local build writes none.
        await writeBuildCommit(process.env, path.resolve(buildPath, '..'));
        // The native launcher, which Settings › Launcher may choose in
        // place of the app's own: the release pinned in package.json,
        // fetched once, checked against its SHA-256 and put in
        // Contents/Library/LoginItems. Packaging stops if it doesn't match.
        // A launcher built from a branch, when the build workflow gives
        // one, takes the release's place.
        const built = nativeLauncherOverride(process.env);
        const pin =
          built?.pin ??
          nativeLauncherPinOf(
            JSON.parse(await readFile('package.json', 'utf8')),
          );
        await placeNativeLauncher({
          zip:
            built?.zip ??
            (await fetchNativeLauncher(pin, NATIVE_LAUNCHER_CACHE)),
          pin,
          contents: path.resolve(buildPath, '..', '..'),
        });
        // Offlane's actions in Shortcuts, when the extension was built
        // (scripts/build-shortcuts.sh, which needs Xcode): put in
        // Contents/Extensions and, on a signed build, signed there as the
        // app is. Without it the app is packaged as before.
        const shortcuts = await builtShortcutsExtension(process.env);
        if (shortcuts) {
          const appex = await placeShortcutsExtension({
            appex: shortcuts,
            contents: path.resolve(buildPath, '..', '..'),
            appId: brand.appBundleId,
            version: JSON.parse(await readFile('package.json', 'utf8')).version,
          });
          if (identity && team) {
            await signShortcutsExtension({
              appex,
              identity,
              team,
              appId: brand.appBundleId,
            });
          }
        } else {
          console.warn(
            'Packaging without the extension for Shortcuts: it isn’t built (scripts/build-shortcuts.sh).',
          );
        }
      }
      for (const name of await runtimePackages(platform, arch)) {
        await cp(
          path.join('node_modules', name),
          path.join(buildPath, 'node_modules', name),
          { recursive: true, dereference: true },
        );
      }
    },
  },
  makers: [
    new MakerSquirrel({
      setupIcon: 'assets/brand/icon.ico',
      // Shown in Windows' installed apps list; it must be a web address.
      iconUrl:
        'https://raw.githubusercontent.com/vkhq/offlane-app/main/assets/brand/icon.ico',
    }),
    new MakerZIP({}, ['darwin']),
    new MakerRpm({
      options: {
        icon: 'assets/brand/icon.png',
        mimeType: [`x-scheme-handler/${URL_SCHEME}`],
      },
    }),
    new MakerDeb({
      options: {
        icon: 'assets/brand/icon.png',
        mimeType: [`x-scheme-handler/${URL_SCHEME}`],
      },
    }),
  ],
  plugins: [
    new AutoUnpackNativesPlugin({}),
    new WebpackPlugin({
      mainConfig,
      // Override when another dev server already holds the default port.
      port: Number(process.env.FORGE_PORT) || 3000,
      // The app's own policy, plus the dev server's live-reload socket.
      // Forge's default allows eval, which Electron warns about.
      devContentSecurityPolicy: `${contentSecurityPolicy}; connect-src 'self' ws://localhost:*`,
      // The router puts real paths in the URL, so reloading on one (or a
      // live reload) must get the page, which lives under its entry's name.
      // Live reload is off: Forge serves the folder it writes the build to,
      // so every file a rebuild rewrites would reload the page again. An
      // edit React Fast Refresh can't take in place still reloads it (see
      // webpack.renderer.config.ts).
      devServer: {
        historyApiFallback: { index: '/main_window/index.html' },
        liveReload: false,
      },
      renderer: {
        config: rendererConfig,
        entryPoints: [
          {
            html: './src/renderer/index.html',
            js: './src/renderer/index.tsx',
            name: 'main_window',
            preload: {
              js: './src/preload/index.ts',
              config: preloadConfig,
            },
          },
          // The launcher panel (src/main/launcher), with its own small
          // preload. Main gets LAUNCHER_WINDOW_WEBPACK_ENTRY and
          // LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY for it.
          {
            html: './src/renderer/launcher/index.html',
            js: './src/renderer/launcher/index.tsx',
            name: 'launcher_window',
            preload: {
              js: './src/preload/launcher.ts',
              config: preloadConfig,
            },
          },
          // Pad's window (src/main/pad), with its own small preload. Main
          // gets PAD_WINDOW_WEBPACK_ENTRY and PAD_WINDOW_PRELOAD_WEBPACK_ENTRY
          // for it.
          {
            html: './src/renderer/pad/index.html',
            js: './src/renderer/pad/index.tsx',
            name: 'pad_window',
            preload: {
              js: './src/preload/pad.ts',
              config: preloadConfig,
            },
          },
        ],
      },
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
