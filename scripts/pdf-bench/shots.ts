// Takes pictures of a story at the main window's usual size and at its
// smallest, in whatever Chromium this machine has, and reports what a
// person would notice: anything sticking out past the window or clipped,
// errors in the console, and requests that failed.

import { constants } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { type Page, chromium } from 'playwright-core';

/** The main window's usual size, and the smallest it can be. */
export const windowSizes = [
  { width: 1220, height: 800 },
  { width: 940, height: 560 },
] as const;

export interface Browser {
  path: string;
  /** Where it was found, to say so. */
  found: string;
}

async function runnable(file: string | undefined) {
  if (!file) return false;
  try {
    await access(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * A Chromium to drive: the one CHROME_PATH names, then Playwright's own,
 * then one on the PATH, then Chrome where macOS keeps it. Null if there is
 * none.
 */
export async function findBrowser(): Promise<Browser | null> {
  const named = process.env.CHROME_PATH;
  if (await runnable(named)) return { path: named!, found: 'CHROME_PATH' };

  const own = chromium.executablePath();
  if (await runnable(own)) return { path: own, found: 'Playwright’s own' };

  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const name of [
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable',
  ])
    for (const dir of dirs) {
      const file = path.join(dir, name);
      if (await runnable(file)) return { path: file, found: `${name} on PATH` };
    }

  for (const app of ['Chromium', 'Google Chrome']) {
    const file = `/Applications/${app}.app/Contents/MacOS/${app}`;
    if (await runnable(file))
      return { path: file, found: `${app} in Applications` };
  }
  return null;
}

/** What a picture found. */
export interface Shot {
  file: string;
  size: string;
  problems: string[];
}

/**
 * Takes a story's pictures, one at each window size, into `outDir`, as
 * `<story>-<width>x<height>.png`. `origin` is the bench's address.
 */
export async function takeShots(
  browser: Browser,
  origin: string,
  story: string,
  outDir: string,
  scale = 1,
): Promise<Shot[]> {
  await mkdir(outDir, { recursive: true });
  const running = await chromium.launch({
    executablePath: browser.path,
    headless: true,
    // Chromium's own sandbox won't start for root, as in a container.
    args: process.getuid?.() === 0 ? ['--no-sandbox'] : [],
  });
  try {
    const shots: Shot[] = [];
    for (const { width, height } of windowSizes) {
      const context = await running.newContext({
        viewport: { width, height },
        deviceScaleFactor: scale,
      });
      // The functions below run in the page, as tsx compiled them, and it
      // names each function through a helper only Node has; the page gets
      // one that does nothing.
      await context.addInitScript({ content: 'globalThis.__name = (f) => f;' });
      const page = await context.newPage();
      const problems: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning')
          problems.push(`Console ${message.type()}: ${message.text()}`);
      });
      page.on('pageerror', (error) =>
        problems.push(`Uncaught: ${error.message}`),
      );
      page.on('requestfailed', (request) =>
        problems.push(
          `Failed: ${request.url()} (${request.failure()?.errorText})`,
        ),
      );
      page.on('response', (response) => {
        if (response.status() >= 400)
          problems.push(`HTTP ${response.status()}: ${response.url()}`);
      });

      await page.goto(`${origin}/story/${story}`, { waitUntil: 'load' });
      await settle(page);
      problems.push(...(await overflow(page)));
      const file = path.join(outDir, `${story}-${width}x${height}.png`);
      await page.screenshot({ path: file });
      shots.push({ file, size: `${width} × ${height}`, problems });
      await context.close();
    }
    return shots;
  } finally {
    await running.close();
  }
}

/** Waits until the story has stopped loading: no requests for a while,
 *  fonts in, and every picture drawn or failed. */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 15_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images].map((image) =>
        image.complete
          ? null
          : new Promise((done) => {
              image.addEventListener('load', done, { once: true });
              image.addEventListener('error', done, { once: true });
            }),
      ),
    );
  });
}

/**
 * What sticks out: a page wider or taller than the window, anything past
 * the window's edge that nothing scrolls to, and text cut off inside a box
 * that hides what doesn't fit, with no ellipsis to say so.
 */
async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight)
      found.push(
        `The page is ${root.scrollWidth} × ${root.scrollHeight}, more than the window.`,
      );

    const name = (element: Element) => {
      const classes = [...element.classList].slice(0, 4).join('.');
      const text = (element.textContent ?? '').trim().slice(0, 30);
      return `<${element.localName}${classes ? `.${classes}` : ''}>${text ? ` “${text}”` : ''}`;
    };
    const clips = (element: Element) =>
      /(auto|scroll|hidden|clip)/.test(getComputedStyle(element).overflow);

    for (const element of document.body.querySelectorAll('*')) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      const past = box.right > innerWidth + 1 || box.bottom > innerHeight + 1;
      let clipped = false;
      for (let up = element.parentElement; up; up = up.parentElement)
        if (clips(up)) clipped = true;
      if (past && !clipped)
        found.push(`${name(element)} runs past the window’s edge.`);

      const style = getComputedStyle(element);
      // Words only a screen reader reads are cut to nothing on purpose.
      if (element.classList.contains('sr-only')) continue;
      if (
        /(hidden|clip)/.test(style.overflowX) &&
        style.textOverflow !== 'ellipsis' &&
        element.scrollWidth > element.clientWidth + 1
      )
        found.push(`${name(element)} is cut off.`);
      if (found.length >= 20) break;
    }
    return found;
  });
}
