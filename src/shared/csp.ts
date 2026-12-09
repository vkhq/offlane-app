/**
 * The page's Content Security Policy. Everything it loads comes from the app
 * itself, and nothing runs from a string. Styles may be inline: style-loader
 * adds the CSS as <style> tags, and React sets style attributes.
 * Sent by the dev server (see forge.config.mts) and by the app:// protocol
 * once packaged (see the main process).
 */
export const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  // Pictures of PDF pages, drawn by main (see main/pdf/pictures.ts), and a
  // Pad page's pictures, handed over as bytes and shown from blob: URLs.
  "img-src 'self' data: pdf: blob:",
  // Finished downloads, for the in-app player (see main/player.ts), and
  // their subtitles, handed over as text and played from a blob: URL.
  "media-src 'self' media: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
