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

> **Early development.** There is no downloadable release yet. Every tool below works; see [Tools](#tools).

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
| `npm run package`                           | Builds the app for your platform into `out/`                                |
| `npm run make`                              | Builds installers (ZIP on macOS, Squirrel on Windows, deb and rpm on Linux) |
| `npm run typecheck` / `npm run lint`        | Checks types, lint and formatting                                           |
| `npm run new-tool -- <group> <id> "<Name>"` | Starts a new tool (see [src/tools/README.md](src/tools/README.md))          |
| `npm run banners` / `npm run icons`         | Rebuilds the Home card images and the app icons                             |

The app's work is done by Offlane's core, which comes built in the `offlane-core` package. To change both together, build a checkout of the core and start the app with `OFFLANE_CORE_DIR` naming it (`OFFLANE_CORE_DIR=../offlane-core npm start`); a packaged app always runs its own copy.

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
