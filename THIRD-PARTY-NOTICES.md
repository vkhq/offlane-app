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

## Noto Sans

The app is drawn in Noto Sans, and text typed onto a PDF's pages is written into the PDF in it, holding only the letters used. It comes from `@fontsource-variable/noto-sans`, which carries its licence with it, in its `LICENSE` file.

- Copyright 2022 The Noto Project Authors (<https://github.com/notofonts/latin-greek-cyrillic>). Licence: SIL Open Font License 1.1 (OFL-1.1), <https://openfontlicense.org>.

## Hand faces for typed signatures

A typed signature is written in one of three faces that ship with the app, from the Fontsource packages named below. Each package carries its licence with it, in its `LICENSE` file.

- **Caveat**, from `@fontsource/caveat` 5.3.0. Copyright 2014 The Caveat Project Authors (<https://github.com/googlefonts/caveat>). Licence: SIL Open Font License 1.1 (OFL-1.1), <https://openfontlicense.org>.
- **Dancing Script**, from `@fontsource/dancing-script` 5.3.0. Copyright 2016 The Dancing Script Project Authors (<https://github.com/googlefonts/DancingScript>), with Reserved Font Name "Dancing Script". Licence: SIL Open Font License 1.1 (OFL-1.1).
- **Homemade Apple**, from `@fontsource/homemade-apple` 5.3.0. Copyright © 2010 by Font Diner, Inc. Licence: Apache License 2.0, <https://www.apache.org/licenses/LICENSE-2.0>.
