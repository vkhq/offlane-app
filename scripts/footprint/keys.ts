// SPDX-License-Identifier: GPL-3.0-or-later
// The keys the launchers' bench posts, and the scripts macOS runs to post
// them. Every key goes to one process, named by its pid, with
// CGEventPostToPid: never to the app in front, and never system-wide. The
// text typed is the bench's own, made of letters, digits and spaces, sent
// as the key codes of a US keyboard, which the Macs in CI have.

/** A key: its virtual key code, and the modifiers held with it. */
export type Key = { code: number; flags?: number };

/** The modifier flags of a CGEvent. */
const COMMAND = 0x100000;
const OPTION = 0x80000;
const CONTROL = 0x40000;
const SHIFT = 0x20000;
const MODIFIERS = COMMAND | OPTION | CONTROL | SHIFT;

/** The modifiers of an accelerator, as Electron and the core write them. */
const MODIFIER_WORDS: Readonly<Record<string, number>> = {
  alt: OPTION,
  option: OPTION,
  command: COMMAND,
  cmd: COMMAND,
  commandorcontrol: COMMAND,
  cmdorctrl: COMMAND,
  control: CONTROL,
  ctrl: CONTROL,
  shift: SHIFT,
};

/** The key codes of a US keyboard, by the character each types. */
const CODES: Readonly<Record<string, number>> = {
  a: 0,
  s: 1,
  d: 2,
  f: 3,
  h: 4,
  g: 5,
  z: 6,
  x: 7,
  c: 8,
  v: 9,
  b: 11,
  q: 12,
  w: 13,
  e: 14,
  r: 15,
  y: 16,
  t: 17,
  '1': 18,
  '2': 19,
  '3': 20,
  '4': 21,
  '6': 22,
  '5': 23,
  '9': 25,
  '7': 26,
  '8': 28,
  '0': 29,
  o: 31,
  u: 32,
  i: 34,
  p: 35,
  l: 37,
  j: 38,
  k: 40,
  n: 45,
  m: 46,
  ' ': 49,
};

/** The other keys the bench presses. What is typed is cleared, and views
 *  and scopes are left, with Esc alone, as a person does. */
export const KEY = {
  escape: { code: 53 },
  enter: { code: 36 },
  /** ⌘K, the actions of the selected row. */
  actions: { code: 40, flags: COMMAND },
} as const satisfies Record<string, Key>;

/** The launcher's hotkey as installed, when none was chosen. */
export const DEFAULT_HOTKEY = 'Alt+Space';

/**
 * The key an accelerator such as "Alt+Space" or "Command+Shift+K" names,
 * with its modifiers: one key the bench can type, and at least one
 * modifier. Null for anything else, which the bench then can't press.
 */
export function hotkeyKey(accelerator: string): Key | null {
  const words = accelerator.split('+').map((word) => word.trim());
  if (words.length < 2 || words.length > 5) return null;
  const last = words.pop()!.toLowerCase();
  const code = CODES[last === 'space' ? ' ' : last];
  if (code === undefined) return null;
  let flags = 0;
  for (const word of words) {
    const flag = MODIFIER_WORDS[word.toLowerCase()];
    if (flag === undefined) return null;
    flags |= flag;
  }
  return { code, flags };
}

/** An accelerator as macOS writes it: ⌥Space, ⌘⇧K. */
export function hotkeyWords(key: Key): string {
  const flags = key.flags ?? 0;
  const character = Object.entries(CODES).find(
    ([, code]) => code === key.code,
  )?.[0];
  return (
    (flags & CONTROL ? '⌃' : '') +
    (flags & OPTION ? '⌥' : '') +
    (flags & SHIFT ? '⇧' : '') +
    (flags & COMMAND ? '⌘' : '') +
    (character === ' ' ? 'Space' : (character ?? '?').toUpperCase())
  );
}

/** The keys that type `text`; throws for a character the bench doesn't
 *  type, so a query can't quietly be typed as something else. */
export function keysOf(text: string): Key[] {
  return [...text].map((character) => {
    const code = CODES[character];
    if (code === undefined) {
      throw new Error(`The bench doesn’t type “${character}”.`);
    }
    return { code };
  });
}

/** Whether a list of keys is one the bench may post: a short list of known
 *  codes with known modifiers only. */
export function isKeyList(value: unknown): value is Key[] {
  if (!Array.isArray(value) || value.length > 200) return false;
  const codes = new Set<number>([
    ...Object.values(CODES),
    ...Object.values(KEY).map((key) => key.code),
  ]);
  return value.every(
    (key) =>
      typeof key === 'object' &&
      key !== null &&
      codes.has((key as Key).code) &&
      ((key as Key).flags === undefined ||
        (Number.isInteger((key as Key).flags) &&
          ((key as Key).flags! & ~MODIFIERS) === 0)),
  );
}

/**
 * Posts keys to one process: its pid, the ms between keys, and the keys
 * as JSON ([{ code, flags }]), each down then up. The keys are the bench's
 * own (keysOf, KEY).
 */
export const POST_KEYS = `ObjC.import('CoreGraphics');
function run(argv) {
  const pid = Number(argv[0]);
  const gap = Number(argv[1]) / 1000;
  const keys = JSON.parse(argv[2]);
  if (!(pid > 0)) throw new Error('No process to post to.');
  keys.forEach((key, at) => {
    if (at > 0 && gap > 0) delay(gap);
    for (const down of [true, false]) {
      const event = $.CGEventCreateKeyboardEvent($(), key.code, down);
      $.CGEventSetFlags(event, key.flags || 0);
      $.CGEventPostToPid(pid, event);
    }
  });
}`;

/**
 * Scrolls one process's panel: its pid, how many steps, and the pixels a
 * step, 16 ms apart, as a trackpad would. Each scroll is aimed at the
 * middle of the process's largest window above the normal ones (its
 * panel), as CGEventCreateScrollWheelEvent2 has no variadic arguments,
 * which JavaScript for Automation can't pass.
 */
export const SCROLL = `ObjC.import('CoreGraphics');
function run(argv) {
  const pid = Number(argv[0]);
  const steps = Number(argv[1]);
  const pixels = Number(argv[2]);
  if (!(pid > 0)) throw new Error('No process to post to.');
  const panels = (ObjC.deepUnwrap(
    ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)),
  ) || []).filter((w) => w.kCGWindowOwnerPID === pid && w.kCGWindowLayer > 0);
  if (panels.length === 0) throw new Error('No panel to scroll.');
  const area = (w) => w.kCGWindowBounds.Width * w.kCGWindowBounds.Height;
  const panel = panels.sort((a, b) => area(b) - area(a))[0].kCGWindowBounds;
  const middle = $.CGPointMake(
    panel.X + panel.Width / 2,
    panel.Y + panel.Height / 2,
  );
  for (let at = 0; at < steps; at += 1) {
    const event = $.CGEventCreateScrollWheelEvent2($(), 0, 1, pixels, 0, 0);
    $.CGEventSetLocation(event, middle);
    $.CGEventPostToPid(pid, event);
    delay(0.016);
  }
}`;

/** The launcher's hotkey as launcher.json keeps it, or the default when
 *  there is no file, no hotkey chosen, or it can't be read. */
export function hotkeyInSettings(text: string | null): string {
  if (text === null) return DEFAULT_HOTKEY;
  try {
    const hotkey = (JSON.parse(text) as { settings?: { hotkey?: unknown } })
      ?.settings?.hotkey;
    return typeof hotkey === 'string' && hotkey.length <= 64
      ? hotkey
      : DEFAULT_HOTKEY;
  } catch {
    return DEFAULT_HOTKEY;
  }
}

/**
 * Posts the launcher's hotkey as a person presses it: to the session
 * (CGEventPost to kCGSessionEventTap), so the hotkey macOS has registered
 * for the launcher fires, as no key posted to one process can make it.
 * Takes the launcher's pid, and the key as JSON ({ code, flags }). The
 * launcher's own process is brought to the front first, and nothing is
 * posted unless it is frontmost, so the key can't land in another app. It
 * reaches the whole session, so the bench runs it only on GitHub's Macs
 * (showWayOf), where nobody else is.
 */
export const POST_HOTKEY = `ObjC.import('CoreGraphics');
ObjC.import('AppKit');
function run(argv) {
  const pid = Number(argv[0]);
  const key = JSON.parse(argv[1]);
  if (!(pid > 0)) throw new Error('No process to bring forward.');
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
  if (!app || app.isNil()) throw new Error('The launcher isn’t running.');
  // 2 is NSApplicationActivateIgnoringOtherApps.
  app.activateWithOptions(2);
  const front = () =>
    $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
  for (let tries = 0; tries < 20 && front() !== pid; tries += 1) delay(0.05);
  if (front() !== pid) {
    throw new Error('The launcher didn’t come to the front, so no key was posted.');
  }
  // 1 is kCGSessionEventTap.
  for (const down of [true, false]) {
    const event = $.CGEventCreateKeyboardEvent($(), key.code, down);
    $.CGEventSetFlags(event, key.flags || 0);
    $.CGEventPost(1, event);
  }
}`;
