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

/**
 * Why Offlane looks in the folders and drives macOS guards, shown when it
 * asks the person the first time. The file index reads them only once the
 * person has chosen Search in Files and allowed it (and never with Full
 * Disk Access given, which needs no asking); Disk Tidy and Screenshot
 * Finder only when they are used. The index walks from a process of its
 * own, an Electron helper, so the helpers carry the same reasons: macOS
 * then names Offlane, with these words, whichever of them asks.
 */
const FOLDER_REASONS = {
  NSDesktopFolderUsageDescription:
    'Offlane lists the files on your Desktop once you choose Search in Files, so you can find them by name, and looks there for screenshots and for what Disk Tidy could clear.',
  NSDocumentsFolderUsageDescription:
    'Offlane lists the files in your Documents folder once you choose Search in Files, so you can find them by name, and looks there for what Disk Tidy could clear.',
  NSDownloadsFolderUsageDescription:
    'Offlane lists the files in your Downloads folder once you choose Search in Files, so you can find them by name, and looks there for what Disk Tidy could clear.',
  NSRemovableVolumesUsageDescription:
    'Offlane looks on drives you connect only when you add them to the folders File Search lists.',
  NSNetworkVolumesUsageDescription:
    'Offlane looks on network drives only when you add them to the folders File Search lists.',
};

const config: ForgeConfig = {
  packagerConfig: {
    // sharp and its libvips stay outside the archive, where the core and
    // its image worker can load them (AutoUnpackNativesPlugin adds every
    // .node too), and so do the core's own PDF engine, which reads its
    // .wasm file from disk, the faces its PDF worker writes text with, and
    // its native parts.
    asar: {
      unpack:
        '{**/node_modules/{sharp,@img}/**,**/.webpack/core/{mupdf,fonts,native}/**}',
    },
    // Permanent once released: see offlane-core/shared/brand.ts.
    appBundleId: brand.appBundleId,
    // Links into the app (offlane://…): macOS learns from Info.plist that
    // Offlane opens them. See src/main/deepLink.ts.
    protocols: [{ name: brand.productName, schemes: [URL_SCHEME] }],
    // assets/brand/icon.icns on macOS, icon.ico on Windows; made from the
    // logo by `npm run icons`.
    icon: 'assets/brand/icon',
    // macOS asks the person before Record Audio can use the microphone, and
    // before the launcher can ask Finder what is selected, ask a browser
    // which page it shows, read and reopen a browser's tabs as a session is
    // shelved and restored, or have System Events restart the Mac, say,
    // showing these reasons; without one the app can't ask at all. The same
    // goes for the camera, calendars, contacts, location and speech
    // recognition, which the launcher's features ask for the first time
    // they need them.
    extendInfo: {
      NSMicrophoneUsageDescription:
        'Offlane records from your microphone when you use Record Audio, or when you choose Microphone as you record your screen.',
      // Recording the Mac's own sound (Record Audio's System Audio and
      // Both), where macOS asks for it as audio capture.
      NSAudioCaptureUsageDescription:
        'Offlane records the sound your Mac plays when you choose System Audio in Record Audio.',
      NSAppleEventsUsageDescription:
        'Offlane asks Finder which files you have selected, so the launcher can open them in a tool, asks your browser which page it shows, for quicklinks and snippets that use it, reads your browser’s open tabs when you shelve your session and opens them again when you restore it, and runs the system commands you pick in the launcher, such as Empty Trash, Toggle Dark Mode and Restart.',
      NSCameraUsageDescription:
        'Offlane shows a preview from your camera when you use Camera Check, and puts you in a corner of a screen recording when you choose Camera as you record your screen.',
      // Full access, as macOS 14 asks for it: reading events needs it, and
      // so does adding one.
      NSCalendarsFullAccessUsageDescription:
        'Offlane shows your upcoming events in the launcher and the menu bar, and adds the events you create from the launcher to your calendar.',
      NSContactsUsageDescription:
        'Offlane finds people in your contacts when you search for them in the launcher, so you can copy their details, email, call or message them, and adds the contacts you create.',
      // The older key is still read by some macOS versions, so both say the
      // same thing.
      NSLocationUsageDescription:
        'Offlane uses your location as the starting point when you ask the calculator for a travel time from where you are.',
      NSLocationWhenInUseUsageDescription:
        'Offlane uses your location as the starting point when you ask the calculator for a travel time from where you are.',
      NSSpeechRecognitionUsageDescription:
        'Offlane turns what you say into text when you use Speak to Type.',
      // Bluetooth Asleep turns Bluetooth off while the Mac sleeps: macOS lets
      // an app use Bluetooth only once it has asked, with this reason.
      NSBluetoothAlwaysUsageDescription:
        'Offlane turns Bluetooth off while your Mac sleeps and back on when it wakes, when you turn on Bluetooth Asleep.',
      ...FOLDER_REASONS,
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
