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

**Download:** [Download the disk image](https://github.com/vkhq/offlane-app/releases/latest/download/Offlane-mac-arm64.dmg), open it and drag Offlane onto Applications. It is signed and notarized, as the app inside it is. Each release on [Releases](https://github.com/vkhq/offlane-app/releases) also has the zip, and a `.sha256` beside each file.

**Uninstall:** `brew uninstall --cask offlane` (add `--zap` to delete its data and settings too), or with the script:

```sh
curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh -s -- --uninstall
```

Add `--zap --yes` to that to delete its data and settings too.

## Key features

- **Works on your computer.** Files are processed locally, with no account and no uploads.
- **One window, many tools.** Video, audio, images, PDF, document, text and file tools, each with a short, focused page.
- **Tools chain together.** When a tool finishes, _What's Next?_ offers every tool that accepts its result, so compress → trim → GIF happens on one page.
- **Tabs and history.** Work in several tabs at once; History reopens any past session exactly as it was.
- **Toolkits on demand.** Heavier programs such as FFmpeg are downloaded only when a tool needs them, from builds published with their full source in [offlane-toolkits](https://github.com/vkhq/offlane-toolkits).
- **Free software.** Licensed under the GPL-3.0-or-later.

## Privacy

Offlane sends nothing about how you use it unless you say yes. The first time you open it, Home asks whether you'd like to share anonymous usage data; until you choose **Share Usage Data**, nothing is sent.

If you do, Offlane counts what you do in it and sends that to Google Analytics:

- **What you use:** which tool you opened or ran, whether it finished, failed or was cancelled, and roughly how long it took (in ranges such as "under 1 second").
- **The launcher:** that it opened, which of its views or action lists you opened, and which of Offlane's own commands or tools you ran from it. For your apps, files, quicklinks and snippets only the kind is sent, never which one.
- **Settings and toolkits:** which setting changed (for some, the choice you made) and which toolkit was installed, updated or removed.
- **About the install:** Offlane's version, the macOS version, the chip type, and the language and region set on your Mac, which is also where the country comes from. A random id is made for the install and is not tied to you. As with any request on the web, Google sees your connection's IP address; Google Analytics says it doesn't store it.

It never sends your files or their names, paths, links, anything you type or search for, what you copy, or error messages. Every event and every value it can carry is listed in [catalogue.ts](https://github.com/vkhq/offlane-core/blob/main/shared/usage/catalogue.ts) in `offlane-core`; anything not on that list is dropped before sending. Google's advertising features are turned off for these events.

**To turn it off:** Settings › Privacy › Share Anonymous Usage Data. Offlane then deletes the random id and anything not yet sent, and keeps only your answer. Turning it on again makes a new id. The same pane shows the most recent events sent.

Builds you make yourself never send anything.

### Your Offlane folder

Offlane saves your results, settings and what you make to one folder on your Mac, `~/Offlane` unless you choose another, so that you can copy it to another Mac. Nothing in it is sent anywhere: it leaves your Mac only if you copy it, or keep it in a folder a cloud service syncs.

- **`data`** holds your results, as ordinary files.
- **Readable in `support`:** settings, aliases, hotkeys and pins, quicklinks, colour schemes, window layouts, work session lists, translate pairs, characters and dictation words, this Mac's own settings, and your scripts. Anyone with a copy of the folder can read these.
- **Locked in `support`:** snippets, recipes, folder rules, Pad pages and their pictures, signatures, History, learnt ranking and calculator history. They're encrypted with a password you choose, and nobody can read them without it, us included. Until you set one, they aren't saved to the folder at all.
- **Not saved unless you turn it on:** clipboard history, what Speak to Type typed, and pictures copied.
- **Never in the folder:** passwords typed in tools, your Offlane sign-in, connected AI apps and their keys, macOS permissions, approval to run a script, toolkits, engines and caches.

Settings › Offlane Folder shows where the folder is, what's in it and how much space it takes, and lets you set its password, move it, check it or stop using it.

## Tools

| Group     | Tools                                                                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Video     | Compress Video, Convert Video, Trim Video, Cut Silences, Cut by Words, Resize Video, Crop Video, Rotate Video, Change Aspect Ratio, Change Speed, Merge Videos, Mute Video, Replace Audio, Burn In Subtitles, Video to GIF, Record Screen, Make Easier to Follow |
| Audio     | Convert Audio, Trim Audio, Clean Up Audio, Record Audio, Extract Audio                                                                                                                                                                                           |
| Images    | Compress Images, Convert Images, Resize Images, Rotate Images, Remove Metadata, Remove Background, Mark Up Image, Add Backdrop                                                                                                                                   |
| PDF       | Organize PDF, Merge PDFs, Split PDF, Compress PDF, Delete Pages, Extract Pages, PDF to Images, Images to PDF, Add Password, Remove Password, Sign PDF, Add Page Numbers, Add Watermark, Crop Pages, Redact PDF, Remove PDF Metadata                              |
| Documents | Convert to PDF, Convert Spreadsheet, Convert PDF, Convert Document                                                                                                                                                                                               |
| Text      | Transcribe, Extract Text, Translate, Summarize                                                                                                                                                                                                                   |
| Files     | Batch Rename, Create Archive, Extract Archive                                                                                                                                                                                                                    |

Remove Background, Extract Text, Transcribe, Translate and Summarize run on macOS's own engines, on your Mac. Remove Background needs macOS 14, Transcribe and Summarize macOS 26, and Translate macOS 26.4; Summarize also needs Apple Intelligence turned on. On a Mac that can't run one, the tool says why and what to do.

Convert to PDF makes PDFs of Markdown, HTML, EPUB and comic books with nothing more to download. Word, Excel, PowerPoint, OpenDocument, RTF, plain text and CSV files need the Documents toolkit, which it offers to install the first time you give it one; the toolkit is built for Macs with Apple silicon.

Convert Spreadsheet changes spreadsheets between Excel, Excel 97–2004, OpenDocument, CSV, TSV and JSON with nothing to download. It keeps values, not charts, pictures, styles or how formulas are worked out. A workbook of several sheets made into CSV, TSV or JSON is a file for each sheet, in a folder named after the workbook.

Convert PDF makes PDFs into Word, Excel, PowerPoint, OpenDocument, RTF, CSV, Markdown, HTML, EPUB or archival PDF/A files, and needs the Documents toolkit too. A scanned PDF's pages are pictures with no text, so it offers to make a searchable PDF of it first, with Extract Text.

Convert Document changes documents between Word, Markdown, HTML, EPUB, plain text, OpenDocument and RTF, and reads Jupyter notebooks, reStructuredText, Org and LaTeX too. It runs on the document converter (pandoc, about 16 MB), which it offers to download the first time, saying its size, who made it and its licence before anything comes. What flows comes over; a page's design (headers, footers, columns, exact fonts) doesn't, and the result says so.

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

Release builds are made on GitHub by the [Build workflow](.github/workflows/build.yml), with the core, the native launcher and the toolkits they download checked together; it can also build with a branch of the core or of the native launcher. [Update dependencies](.github/workflows/update-deps.yml) takes in each new release of either. `scripts/install-build.sh` installs the newest build on your Mac; with `--download <folder>` it fetches one ahead, and `--from <folder>` installs it when it suits you.

A build you make yourself is not signed and has no auto-update. The tests are described in [src/tests/README.md](src/tests/README.md).

## Support

- **Bugs and ideas:** [GitHub Issues](https://github.com/vkhq/offlane-app/issues)
- **Email:** offlaneapp@gmail.com
- **Website:** [offlane.app](https://www.offlane.app)

## Contributing

Issues and discussion are welcome. Outside pull requests will need a signed Contributor License Agreement, which isn't published yet, so they can't be merged for now. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Offlane's code is free software under the [GNU General Public License v3.0 or later](LICENSE). Toolkits carry their own licences, listed in each [offlane-toolkits release](https://github.com/vkhq/offlane-toolkits/releases). The camera RAW reader in the Media toolkit is made with [LibRaw](https://www.libraw.org), used under the LGPL 2.1.

The Offlane name, logo and app icons in [assets/brand/](assets/brand/) are not covered by the GPL: they are trademarks and all rights reserved. You're welcome to fork the code, but a fork must use its own name and icon. See [TRADEMARKS.md](TRADEMARKS.md) for what's allowed and what a fork must change.
