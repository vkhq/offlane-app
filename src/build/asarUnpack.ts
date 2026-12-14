// SPDX-License-Identifier: GPL-3.0-or-later
// What stays outside the app's archive, for Forge (see forge.config.mts).
// The packager hands this pattern to @electron/asar, which matches every
// file against it with minimatch; AutoUnpackNativesPlugin then adds every
// .node file to it. Kept here so that a test can pack a small tree with the
// same pattern and the same asar, and see that what must load from disk
// still lands there when either of them changes.
//
// Runs only while packaging, never in the app.

/**
 * sharp and its libvips stay outside the archive, where the core and its
 * image worker can load them, and so do the core's own PDF engine, which
 * reads its .wasm file from disk, the faces its PDF worker writes text with,
 * and its native parts.
 */
export const ASAR_UNPACK =
  '{**/node_modules/{sharp,@img}/**,**/.webpack/core/{mupdf,fonts,native}/**}';
