// Looks at a story the way a person who doesn't use a mouse, or doesn't
// see the screen well, would meet it, and reports what would stop them:
// controls with no name, text too faint to read, targets too small to hit,
// a Tab order that never reaches the main button or loses the focus ring,
// movement that Reduce Motion doesn't stop, and a screen at 200% that hides
// what it can't fit.
//
//   npm run pdf-bench -- --audit [story…]

import { type Browser as Running, type Page, chromium } from 'playwright-core';

import type { Browser } from './shots';

/** What one story was found to have. */
export interface Audit {
  story: string;
  problems: string[];
  /** Whether Tab alone reached the brand button, when there is one. */
  reachedMain: boolean | null;
}

/** The most Tab presses tried before giving up on reaching the end. */
const MOST_TABS = 120;

/** Roles a person acts on, so each needs a name to be told apart. */
const ACTED_ON = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'dialog',
  'alertdialog',
  'tree',
  'treeitem',
  'menu',
  'radiogroup',
  'tablist',
]);

export async function auditStories(
  browser: Browser,
  origin: string,
  stories: string[],
): Promise<Audit[]> {
  const running = await chromium.launch({
    executablePath: browser.path,
    headless: true,
    args: process.getuid?.() === 0 ? ['--no-sandbox'] : [],
  });
  try {
    const audits: Audit[] = [];
    for (const story of stories)
      audits.push(await auditStory(running, origin, story));
    return audits;
  } finally {
    await running.close();
  }
}

async function open(
  running: Running,
  origin: string,
  story: string,
  options: Parameters<Running['newContext']>[0],
) {
  const context = await running.newContext(options);
  await context.addInitScript({ content: 'globalThis.__name = (f) => f;' });
  const page = await context.newPage();
  await page.goto(`${origin}/story/${story}`, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 15_000 });
  // Stories that act on their own (keys pressed, a run started) finish.
  await page.waitForTimeout(1200);
  return { context, page };
}

async function auditStory(
  running: Running,
  origin: string,
  story: string,
): Promise<Audit> {
  const problems: string[] = [];

  const usual = await open(running, origin, story, {
    viewport: { width: 1220, height: 800 },
  });
  problems.push(...(await unnamed(usual.page)));
  problems.push(...(await usual.page.evaluate(lookChecks)));
  const tabbing = await tabThrough(usual.page);
  problems.push(...tabbing.problems);
  await usual.context.close();

  const still = await open(running, origin, story, {
    viewport: { width: 1220, height: 800 },
    reducedMotion: 'reduce',
  });
  problems.push(...(await still.page.evaluate(movement)));
  await still.context.close();

  // The usual window at 200%: half as many CSS pixels, each twice as big.
  const large = await open(running, origin, story, {
    viewport: { width: 610, height: 400 },
    deviceScaleFactor: 2,
  });
  problems.push(
    ...(await large.page.evaluate(atLarge)).map((line) => `At 200%: ${line}`),
  );
  await large.context.close();

  return {
    story,
    problems: [...new Set(problems)],
    reachedMain: tabbing.reachedMain,
  };
}

/** Controls whose computed name is empty, from Chromium's own tree. */
async function unnamed(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as {
    nodes: {
      ignored: boolean;
      role?: { value: string };
      name?: { value: string };
      backendDOMNodeId?: number;
    }[];
  };
  const found: string[] = [];
  for (const node of nodes) {
    const role = node.role?.value ?? '';
    if (node.ignored || !ACTED_ON.has(role)) continue;
    if ((node.name?.value ?? '').trim()) continue;
    let where = '';
    if (node.backendDOMNodeId) {
      const { object } = (await cdp.send('DOM.resolveNode', {
        backendNodeId: node.backendDOMNodeId,
      })) as { object: { objectId?: string } };
      if (object.objectId) {
        const described = (await cdp.send('Runtime.callFunctionOn', {
          objectId: object.objectId,
          functionDeclaration:
            'function () { return this.outerHTML.slice(0, 140); }',
          returnByValue: true,
        })) as { result: { value: string } };
        where = described.result.value;
      }
    }
    found.push(`A ${role} has no name: ${where}`);
  }
  await cdp.detach();
  return found;
}

/**
 * Tabs through the page from the top, and says where the focus can't be
 * seen, sits on something not on screen, or never reaches the brand button.
 */
async function tabThrough(page: Page) {
  const problems: string[] = [];
  const seen: string[] = [];
  let reachedMain: boolean | null = await page.evaluate(() =>
    document.querySelector('button.bg-brand:not([tabindex="-1"])')
      ? false
      : null,
  );
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  for (let press = 0; press < MOST_TABS; press++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(focusSeen);
    if (!stop) break;
    if (seen.includes(stop.id)) break;
    seen.push(stop.id);
    if (stop.main) reachedMain = true;
    problems.push(...stop.problems);
  }
  if (reachedMain === false)
    problems.push('Tab never reaches the brand button.');
  return { problems, reachedMain };
}

/** Runs in the page: the element with the focus, and whether a person can
 *  see that it has it. Null when the focus left the page. */
async function focusSeen() {
  const element = document.activeElement as HTMLElement | null;
  if (!element || element === document.body) return null;
  const describe = (el: Element) => {
    const label =
      el.getAttribute('aria-label') ??
      el.getAttribute('title') ??
      (el.textContent ?? '').trim().slice(0, 30);
    return `<${el.localName}${el.getAttribute('role') ? ` role=${el.getAttribute('role')}` : ''}> “${label}”`;
  };
  const id = `${describe(element)}@${[...document.querySelectorAll('*')].indexOf(element)}`;
  const problems: string[] = [];

  const box = element.getBoundingClientRect();
  if (box.width < 1 || box.height < 1)
    problems.push(
      `The focus is on something with no size: ${describe(element)}`,
    );
  else if (
    box.bottom < 0 ||
    box.right < 0 ||
    box.top > innerHeight ||
    box.left > innerWidth
  )
    problems.push(`The focus is off screen: ${describe(element)}`);

  // What may show the focus: the element, its parent (a field's frame),
  // its own parts (a slider's knob), and the option a list points to.
  const shown = [
    element,
    element.parentElement,
    ...[...element.children].slice(0, 20),
  ].filter(Boolean) as Element[];
  const pointed = element.getAttribute('aria-activedescendant');
  if (pointed) {
    const option = document.getElementById(pointed);
    if (option) shown.push(option, ...option.querySelectorAll('*'));
  }
  const look = (el: Element) => {
    const s = getComputedStyle(el);
    return [
      // A hidden outline is often a clear one of full width, so its
      // colour is what changes.
      s.outlineStyle === 'none'
        ? ''
        : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
      s.boxShadow,
      s.backgroundColor,
      s.borderColor,
      s.color,
      s.opacity,
    ].join('|');
  };
  // React draws a change of focus a frame later, so each look waits.
  const frames = () =>
    new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  await frames();
  const focused = shown.map(look);
  element.blur();
  await frames();
  const blurred = shown.map(look);
  element.focus({ preventScroll: true });
  await frames();
  if (focused.every((value, index) => value === blurred[index]))
    problems.push(`No focus ring can be seen on ${describe(element)}`);

  return {
    id,
    problems,
    main:
      element.localName === 'button' && element.classList.contains('bg-brand'),
  };
}

/** Runs in the page: contrast and target size. */
function lookChecks() {
  const found: string[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const rgba = (color: string): [number, number, number, number] => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (
    top: [number, number, number, number],
    under: [number, number, number],
  ): [number, number, number] => [
    top[0] * top[3] + under[0] * (1 - top[3]),
    top[1] * top[3] + under[1] * (1 - top[3]),
    top[2] * top[3] + under[2] * (1 - top[3]),
  ];
  const light = ([r, g, b]: [number, number, number]) => {
    const one = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * one(r) + 0.7152 * one(g) + 0.0722 * one(b);
  };
  const ratio = (a: [number, number, number], b: [number, number, number]) => {
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const describe = (el: Element) =>
    `<${el.localName}> “${(el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 40)}”`;

  // The colour behind an element: its backgrounds, laid from the page up.
  // Null when a picture or gradient is behind it, which can't be judged.
  const behind = (el: Element): [number, number, number] | null => {
    const layers: [number, number, number, number][] = [];
    for (let up: Element | null = el; up; up = up.parentElement) {
      const s = getComputedStyle(up);
      if (s.backgroundImage !== 'none') return null;
      if (up.localName === 'img' || up.localName === 'canvas') return null;
      const colour = rgba(s.backgroundColor);
      if (colour[3] > 0) layers.push(colour);
      if (colour[3] >= 1) break;
    }
    let base: [number, number, number] = [255, 255, 255];
    for (const layer of layers.reverse()) base = over(layer, base);
    return base;
  };
  const hidden = (el: Element) => {
    for (let up: Element | null = el; up; up = up.parentElement) {
      const s = getComputedStyle(up);
      if (s.visibility === 'hidden' || s.display === 'none') return true;
      if (Number(s.opacity) === 0) return true;
      if (up.classList.contains('sr-only')) return true;
    }
    return false;
  };
  const off = (el: Element) =>
    !!el.closest(
      'button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled=true], fieldset:disabled',
    );
  const fade = (el: Element) => {
    let value = 1;
    for (let up: Element | null = el; up; up = up.parentElement)
      value *= Number(getComputedStyle(up).opacity);
    return value;
  };
  // Something drawn over a page's picture is judged by the picture, which
  // this can't see.
  const overPicture = (el: Element) => {
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    return document
      .elementsFromPoint(x, y)
      .some((under) => under.localName === 'img' && !el.contains(under));
  };

  // Alike lines (page numbers under every page) are said once, counted.
  const faint = new Map<string, { line: string; times: number }>();
  for (const el of document.body.querySelectorAll('*')) {
    const own = [...el.childNodes].some(
      (node) => node.nodeType === 3 && (node.textContent ?? '').trim(),
    );
    if (!own || hidden(el) || off(el)) continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    if (box.bottom < 0 || box.top > innerHeight) continue;
    const s = getComputedStyle(el);
    const back = behind(el);
    if (!back || overPicture(el)) continue;
    const fore = rgba(s.color);
    fore[3] *= fade(el);
    const shown = over(fore, back);
    const size = parseFloat(s.fontSize);
    const bold = Number(s.fontWeight) >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    const need = large ? 3 : 4.5;
    const got = ratio(shown, back);
    if (got < need) {
      const key = `${got.toFixed(2)}|${s.color}|${el.localName}|${el.getAttribute('class')}`;
      const had = faint.get(key);
      if (had) had.times++;
      else
        faint.set(key, {
          line: `Text at ${got.toFixed(2)}:1 (needs ${need}): ${describe(el)} in ${s.color}`,
          times: 1,
        });
    }
  }
  for (const { line, times } of faint.values())
    found.push(times > 1 ? `${line}, and ${times - 1} more like it` : line);

  // Targets: at least 24 by 24, or far enough from the next one that a
  // 24-pixel circle on each touches no other.
  const targets = [
    ...document.querySelectorAll<HTMLElement>(
      'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=slider], [role=option]',
    ),
  ].filter((el) => {
    if (hidden(el) || off(el)) return false;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    // A link inside a sentence is exempt.
    if (el.localName === 'a' && getComputedStyle(el).display === 'inline')
      return false;
    return true;
  });
  const boxOf = (el: HTMLElement) => {
    const label = el.localName === 'input' ? el.closest('label') : null;
    return (label ?? el).getBoundingClientRect();
  };
  const small = targets.filter((el) => {
    const box = boxOf(el);
    return box.width < 24 - 0.01 || box.height < 24 - 0.01;
  });
  const centre = (box: DOMRect) => [
    box.left + box.width / 2,
    box.top + box.height / 2,
  ];
  for (const el of small) {
    const box = boxOf(el);
    const [x, y] = centre(box);
    const crowded = targets.some((other) => {
      if (other === el || other.contains(el) || el.contains(other))
        return false;
      const them = boxOf(other);
      if (small.includes(other)) {
        const [ox, oy] = centre(them);
        return Math.hypot(ox - x, oy - y) < 24;
      }
      const dx = Math.max(them.left - x, 0, x - them.right);
      const dy = Math.max(them.top - y, 0, y - them.bottom);
      return Math.hypot(dx, dy) < 12;
    });
    if (crowded)
      found.push(
        `A target ${Math.round(box.width)} × ${Math.round(box.height)}, crowded: ${describe(el)} ${el.getAttribute('aria-label') ?? el.getAttribute('title') ?? ''}`,
      );
  }
  return found;
}

/** Runs in the page with Reduce Motion on: anything that still moves. */
function movement() {
  const found = new Set<string>();
  const moving =
    /(transform|translate|scale|rotate|left|top|right|bottom|width|height|margin|inset|all)/;
  const longest = (list: string) =>
    Math.max(...list.split(',').map((part) => parseFloat(part) || 0));
  for (const el of document.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    const named = `<${el.localName} class="${(el.getAttribute('class') ?? '').slice(0, 120)}">`;
    if (
      s.transitionProperty !== 'none' &&
      moving.test(s.transitionProperty) &&
      longest(s.transitionDuration) > 0
    )
      found.add(
        `Moves under Reduce Motion (${s.transitionProperty}): ${named}`,
      );
    if (s.animationName !== 'none' && longest(s.animationDuration) > 0)
      found.add(`Animates under Reduce Motion (${s.animationName}): ${named}`);
  }
  return [...found];
}

/** Runs in the page at 200%: the brand button out of reach, and text cut
 *  off with nothing to say so. */
function atLarge() {
  const found: string[] = [];
  const main = document.querySelector<HTMLElement>(
    'button.bg-brand:not([tabindex="-1"])',
  );
  if (main) {
    main.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const box = main.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const top = document.elementFromPoint(x, y);
    if (
      box.bottom > innerHeight + 1 ||
      box.right > innerWidth + 1 ||
      box.top < -1 ||
      box.left < -1 ||
      !top ||
      !(main === top || main.contains(top))
    )
      found.push('The brand button can’t be reached.');
  }
  for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
    const s = getComputedStyle(el);
    const own = [...el.childNodes].some(
      (node) => node.nodeType === 3 && (node.textContent ?? '').trim(),
    );
    if (!own || el.classList.contains('sr-only')) continue;
    if (
      /(hidden|clip)/.test(s.overflowX) &&
      s.textOverflow !== 'ellipsis' &&
      el.scrollWidth > el.clientWidth + 1
    )
      found.push(
        `Text cut off: <${el.localName}> “${(el.textContent ?? '').trim().slice(0, 40)}”`,
      );
    if (found.length > 12) break;
  }
  return found;
}
