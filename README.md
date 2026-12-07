<p align="center">
  <img src="assets/brand/logo.png" width="96" alt="Offlane logo">
</p>

<h1 align="center">Offlane</h1>

<p align="center">
  <strong>Everyday tools for video, audio, images, PDFs and text, in one desktop app that works on your own computer.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-GPL--3.0--or--later-blue" alt="Licence: GPL-3.0-or-later"></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey" alt="Platforms: macOS, Windows, Linux">
  <img src="https://img.shields.io/badge/status-early%20development-orange" alt="Status: early development">
</p>

<p align="center">
  <img src="assets/homepage_screenshot.png" alt="Offlane's Home screen: tool cards grouped by category, with tabs along the top and a sidebar of tool groups" width="900">
</p>

Offlane brings nearly fifty small tools together in one window: compress a video, turn part of it into a GIF, merge some PDFs, strip the location from a photo. Your files stay on your machine; nothing is uploaded to a server to be processed.

> **Early development.** Every tool below works; see [Tools](#tools).

## Install

Offlane needs a Mac with Apple silicon and macOS 13 or later.

**Homebrew:**

```sh
brew tap vkhq/tap
brew trust --cask vkhq/tap/offlane
brew install --cask offlane
```

Homebrew asks you to trust a cask that comes from a tap other than its own, which is what `brew trust` does.

**Script:**

```sh
curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh
```

Before it installs anything, it checks the download's SHA-256 checksum, its signature and Apple's notarization. Options go after `sh -s --`, for example to install a given version:

```sh
curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh -s -- --version 1.0.1
```

**Download:** get the zip from [Releases](https://github.com/vkhq/offlane-app/releases) and move Offlane to Applications.

**Uninstall:** `brew uninstall --cask offlane` (add `--zap` to delete its data and settings too), or with the script:

```sh
curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh -s -- --uninstall
```

Add `--zap --yes` to that to delete its data and settings too.

## Key features

- **Works on your computer.** Files are processed locally, with no account and no uploads.
- **One window, many tools.** Video, audio, images, PDF, text and file tools, each with a short, focused page.
- **Tools chain together.** When a tool finishes, _What's Next?_ offers every tool that accepts its result, so compress → trim → GIF happens on one page.
- **Tabs and history.** Work in several tabs at once; History reopens any past session exactly as it was.
- **Toolkits on demand.** Heavier programs such as FFmpeg are downloaded only when a tool needs them, from builds published with their full source in [offlane-toolkits](https://github.com/vkhq/offlane-toolkits).
- **Free software.** Licensed under the GPL-3.0-or-later.

## Tools

| Group  | Tools                                                                                                                                                                                                                               |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Video  | Compress Video, Convert Video, Trim Video, Resize Video, Crop Video, Rotate Video, Change Aspect Ratio, Change Speed, Merge Videos, Mute Video, Replace Audio, Burn In Subtitles, Video to GIF, Download Video                      |
| Audio  | Convert Audio, Trim Audio, Clean Up Audio, Record Audio, Extract Audio                                                                                                                                                              |
| Images | Compress Images, Convert Images, Resize Images, Rotate Images, Remove Metadata, Remove Background                                                                                                                                   |
| PDF    | Organize PDF, Merge PDFs, Split PDF, Compress PDF, Delete Pages, Extract Pages, PDF to Images, Images to PDF, Add Password, Remove Password, Sign PDF, Add Page Numbers, Add Watermark, Crop Pages, Redact PDF, Remove PDF Metadata |
| Text   | Transcribe, Extract Text, Translate, Summarize                                                                                                                                                                                      |
| Files  | Batch Rename                                                                                                                                                                                                                        |

Remove Background, Extract Text, Transcribe, Translate and Summarize run on macOS's own engines, on your Mac. Remove Background needs macOS 14, Transcribe and Summarize macOS 26, and Translate macOS 26.4; Summarize also needs Apple Intelligence turned on. On a Mac that can't run one, the tool says why and what to do.

## Build from source

You need [Node.js](https://nodejs.org) 22 or later, npm, and [gitleaks](https://github.com/gitleaks/gitleaks#installing) (used by the pre-commit check).

```sh
git clone https://github.com/vkhq/offlane-app.git
cd offlane-app
npm install
npm start
```

| Command                                     | What it does                                                                |
| ------------------------------------------- | --------------------------------------------------------------------------- |
| `npm start`                                 | Runs the app in development                                                 |
| `npm run dev`                               | Runs the app on a checkout of the core, restarting as the core changes      |
| `npm run package`                           | Builds the app for your platform into `out/`                                |
| `npm run make`                              | Builds installers (ZIP on macOS, Squirrel on Windows, deb and rpm on Linux) |
| `npm run typecheck` / `npm run lint`        | Checks types, lint and formatting                                           |
| `npm run new-tool -- <group> <id> "<Name>"` | Starts a new tool (see [src/tools/README.md](src/tools/README.md))          |
| `npm run banners` / `npm run icons`         | Rebuilds the Home card images and the app icons                             |

The app's work is done by Offlane's core, which comes built in the `offlane-core` package. To change both together, clone the core beside this repository and run `npm run dev` (or name another checkout with `OFFLANE_CORE_DIR`). It keeps the core built as you edit it or pull changes into it, links the app to it, and restarts the core and the app after each change. The app keeps its data in an `Offlane Dev` folder of its own while it does, so an installed Offlane is never the one it talks to (`npm run dev -- --shared-data` shares the installed app's). A packaged app always runs its own copy of the core.

Release builds are made on GitHub by the [Build workflow](.github/workflows/build.yml), with the core, the native launcher and the toolkits they download checked together; it can also build with a branch of the core or of the native launcher. [Update dependencies](.github/workflows/update-deps.yml) takes in each new release of either. `scripts/install-build.sh` installs the newest build on your Mac.

A build you make yourself is not signed and has no auto-update. The tests are described in [src/tests/README.md](src/tests/README.md).

## Support

- **Bugs and ideas:** [GitHub Issues](https://github.com/vkhq/offlane-app/issues)
- **Email:** offlaneapp@gmail.com
- **Website:** [offlane.app](https://www.offlane.app)

## Contributing

Issues and discussion are welcome. Outside pull requests will need a signed Contributor License Agreement, which isn't published yet, so they can't be merged for now. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Offlane's code is free software under the [GNU General Public License v3.0 or later](LICENSE). Toolkits carry their own licences, listed in each [offlane-toolkits release](https://github.com/vkhq/offlane-toolkits/releases).

The Offlane name, logo and app icons in [assets/brand/](assets/brand/) are not covered by the GPL: they are trademarks and all rights reserved. You're welcome to fork the code, but a fork must use its own name and icon. See [TRADEMARKS.md](TRADEMARKS.md) for what's allowed and what a fork must change.
