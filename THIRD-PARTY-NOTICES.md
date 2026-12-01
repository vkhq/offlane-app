# Third-party notices

Offlane is free software under the GNU General Public License v3.0 or later (see `LICENSE`). The app also ships the software below, each under its own licence. Toolkits downloaded on demand, such as FFmpeg, carry their own licences with them.

## MuPDF

The PDF tools work with MuPDF, through its WebAssembly build `mupdf` 1.28.6.

- Copyright © 2004–2026 Artifex Software, Inc.
- Licence: GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). The full text ships with the app, in `node_modules/mupdf/LICENSE` inside its resources, and is at <https://www.gnu.org/licenses/agpl-3.0.txt>.
- Source: <https://github.com/ArtifexSoftware/mupdf.js> (the WebAssembly build, version 1.28.6) and <https://cgit.ghostscript.com/mupdf.git/> (MuPDF itself). Offlane uses it unchanged.

## sharp and libvips

The image tools work with sharp, which ships libvips.

- sharp: Apache License 2.0; the text ships with the app, in `node_modules/sharp/LICENSE` inside its resources. Source: <https://github.com/lovell/sharp>.
- libvips: GNU Lesser General Public License v3.0 or later; the text is at <https://www.gnu.org/licenses/lgpl-3.0.txt>. Source: <https://github.com/libvips/libvips>.
