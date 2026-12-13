// Checks of a screen's markup as it renders, shared by the recipes' screen
// tests: drawn only in the theme's colours (the main window is light, and
// stays so in Dark Mode, so nothing may follow the system's appearance on
// its own), usable from the keyboard and by VoiceOver, and fitting the
// window at its narrowest.
import assert from 'node:assert/strict';

/** The main window's narrowest width, and the sidebar beside the page. */
export const NARROWEST = 940;
const SIDEBAR = 220;

/** Every class used in the markup. */
export const classesOf = (html: string): string[] =>
  [...html.matchAll(/class="([^"]*)"/g)].flatMap(([, list]) =>
    list.split(/\s+/).filter(Boolean),
  );

/** Tailwind's own palette, which the theme's tokens stand in for. */
const PALETTE =
  /^(?:[a-z-]+:)*(?:bg|text|ring|border|from|to|via|fill|stroke|outline|accent|shadow|decoration|divide|placeholder)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d+)?(?:\/\d+)?$/;

/**
 * Light and dark: only the theme's tokens colour it, and nothing changes
 * with the system's appearance (no `dark:` variant, no colour set by hand),
 * so it looks as the rest of the window does in Light and in Dark Mode.
 */
export function themeOnly(html: string): void {
  const classes = classesOf(html);
  assert.deepEqual(
    classes.filter((name) => name.startsWith('dark:')),
    [],
  );
  assert.deepEqual(
    classes.filter((name) => PALETTE.test(name)),
    [],
  );
  assert.doesNotMatch(html, / style="/);
  assert.doesNotMatch(html, /#[0-9a-f]{3,8}\b|rgb\(/i);
}

/** The widths of a fixed size the markup sets, in pixels. */
function fixedWidths(html: string): number[] {
  return classesOf(html).flatMap((name) => {
    const plain = /^(?:min-)?w-(\d+(?:\.\d+)?)$/.exec(name);
    if (plain) return [Number(plain[1]) * 4];
    const exact = /^(?:min-)?w-\[(\d+)px\]$/.exec(name);
    return exact ? [Number(exact[1])] : [];
  });
}

/** At 940 px: nothing set wider than the page beside the sidebar. */
export function fitsNarrowest(html: string): void {
  const room = NARROWEST - SIDEBAR;
  for (const width of fixedWidths(html)) {
    assert.ok(width <= room, `${width}px is wider than ${room}px`);
  }
}

/** The words a control is named by: its label, or what it says. */
const nameOf = (tag: string, inner: string) =>
  /aria-label="([^"]+)"/.exec(tag)?.[1] ?? inner.replace(/<[^>]*>/g, '').trim();

/**
 * By keyboard and VoiceOver: every button is named and reachable, every
 * field labelled, a focus ring shown wherever the outline is taken away,
 * and a dialog named by its title.
 */
export function keyboardReady(html: string): void {
  for (const [, tag, inner] of html.matchAll(
    /(<button\b[^>]*>)([\s\S]*?)<\/button>/g,
  )) {
    assert.ok(nameOf(tag, inner), `a button with no name: ${tag}`);
    assert.doesNotMatch(tag, /tabindex="-1"/);
  }
  for (const found of html.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)) {
    const [tag] = found;
    if (/type="(?:hidden|file)"/.test(tag)) continue;
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    // A field inside its label is named by the label's words.
    const before = html.slice(0, found.index);
    const inLabel =
      before.lastIndexOf('<label') > before.lastIndexOf('</label>');
    const labelled =
      inLabel ||
      /aria-label(?:ledby)?="/.test(tag) ||
      (id !== undefined && html.includes(`for="${id}"`));
    assert.ok(labelled, `a field with no label: ${tag}`);
    assert.doesNotMatch(tag, /tabindex="-1"/);
  }
  for (const [tag] of html.matchAll(/<[a-z]+\b[^>]*\boutline-none\b[^>]*>/g)) {
    assert.match(tag, /focus(?:-visible|-within)?:(?:ring|border|bg)/, tag);
  }
  for (const [tag] of html.matchAll(/<[a-z]+\b[^>]*role="dialog"[^>]*>/g)) {
    assert.match(tag, /aria-modal/);
    const title = /aria-labelledby="([^"]+)"/.exec(tag)?.[1];
    assert.ok(title && html.includes(`id="${title}"`), 'an unnamed dialog');
  }
}
