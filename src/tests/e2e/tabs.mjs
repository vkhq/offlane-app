// End-to-end checks for the router and tabs, run against a live app window
// over the Chrome DevTools Protocol. Start the app with a debugging port,
// on a port of its own:
//
//   OFFLANE_USE_VENDOR=1 FORGE_PORT=3100 npx electron-forge start -- --remote-debugging-port=9333
//
// then run `npm run test:e2e`. For a packaged build, launch it with
// --remote-debugging-port=9333 and set APP_URL=app://bundle/main_window/.
// Needs Node 22 or later, for its built-in WebSocket.

const cdpPort = process.env.CDP_PORT ?? '9333';
const appUrl = process.env.APP_URL ?? 'http://localhost:3100/main_window/';
const base = '/main_window';

const targets = await (
  await fetch(`http://localhost:${cdpPort}/json/list`)
).json();
const target = targets.find((candidate) => candidate.url.includes(base));
if (!target) throw new Error(`No app window on debugging port ${cdpPort}`);

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener('open', resolve));
let lastId = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  pending.get(message.id)?.(message);
  pending.delete(message.id);
});

const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++lastId;
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Evaluates `expression` in the page and returns its value. */
async function run(expression) {
  const { result } = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ?? expression,
    );
  }
  return result.result.value;
}

/** Presses Cmd (with Shift if asked) and a key. */
async function shortcut(code, key, shift = false) {
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', {
      type,
      code,
      key,
      modifiers: 4 | (shift ? 8 : 0),
      windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0),
    });
  }
  await sleep(300);
}

/** Clicks the first element matching `selector`, with Cmd held if asked. */
async function click(selector, meta = false) {
  const found = await run(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element?.dispatchEvent(new MouseEvent('click',
      { bubbles: true, cancelable: true, button: 0, metaKey: ${meta} }));
    return !!element;
  })()`);
  if (!found) throw new Error(`Nothing to click at ${selector}`);
  await sleep(300);
}

const link = (path) => `a[href="${base}${path}"]`;
const clickTab = (id) => click(`[data-tab-id="${id}"]`);

/** The URL, the page showing, and the tab strip (Home has no tab in it). */
const state = () =>
  run(`({
    path: location.pathname.slice(${base.length}) || '/',
    hash: location.hash,
    pages: document.querySelectorAll('main').length,
    title: document.querySelector('main h1')?.textContent ?? '',
    tabs: [...document.querySelectorAll('[data-tab-id]')].map((tab) => tab.dataset.tabId),
    active: document.querySelector('[data-tab-id][aria-selected="true"]')?.dataset.tabId ?? 'home',
  })`);

const field = `main input:not([type="file"])`;

/** A file of its own in the system's temporary folder, to drop. */
async function tempFile(name) {
  const { mkdtempSync, writeFileSync, realpathSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'offlane-e2e-')));
  const file = join(dir, name);
  writeFileSync(file, 'not really a video');
  return file;
}

/** Drags files from outside the window and drops them at (x, y). */
async function dropFiles(files, x = 60, y = 600) {
  const data = { items: [], files, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await send('Input.dispatchDragEvent', { type, x, y, data });
  }
  await sleep(600);
}

/**
 * A real video, made with the checkout's own ffmpeg (vendor/, as the app
 * finds it with OFFLANE_USE_VENDOR), long enough that compressing it takes
 * a few seconds.
 */
async function testVideo() {
  const { execFileSync } = await import('node:child_process');
  const file = await tempFile('test clip.mp4');
  execFileSync(`vendor/darwin-${process.arch}/bin/ffmpeg`, [
    ...['-y', '-loglevel', 'error', '-f', 'lavfi'],
    ...['-i', 'testsrc2=size=1920x1080:rate=30', '-t', '20'],
    ...['-pix_fmt', 'yuv420p', file],
  ]);
  return file;
}

/** Clicks the first button on the page whose words start with `text`. */
async function clickButton(text) {
  const found = await run(`(() => {
    const button = [...document.querySelectorAll('main button')]
      .find((one) => one.textContent.trim().startsWith(${JSON.stringify(text)}));
    button?.click();
    return !!button;
  })()`);
  if (!found) throw new Error(`No button "${text}"`);
  await sleep(500);
}

/** Waits up to `ms` for `expression` to be true in the page. */
async function until(expression, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    if (await run(expression)) return true;
  }
  return false;
}

/** The words a tab shows. */
const tabText = (id) =>
  run(`document.querySelector('[data-tab-id="${id}"]')?.textContent ?? ''`);

/** The text of the page showing. */
const pageText = () => run(`document.querySelector('main')?.innerText ?? ''`);

async function typeLink(text) {
  await run(`(() => {
    const input = document.querySelector('${field}');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
      .set.call(input, ${JSON.stringify(text)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(200);
}

/** A fresh window: no saved tabs or history, on Home. */
async function fresh() {
  await run(`sessionStorage.clear(); localStorage.clear()`);
  // As a returning user: the first-launch toolkit screen already seen, and
  // Download Video turned on (it runs vendor/'s yt-dlp).
  await run(`window.downloader.updateSettings({ toolkitsOnboarded: true })`);
  await run(
    `window.externalTools.rescan().then(() => window.externalTools.setEnabled('ytdlp', true))`,
  );
  await send('Page.navigate', { url: appUrl });
  await sleep(2500);
}

async function reload() {
  await send('Page.reload');
  await sleep(2500);
}

const cases = {
  async 'URL has a real path, no hash'() {
    const now = await state();
    expect(now.path === '/' && now.hash === '', now);
  },

  async 'a Home card opens a tool in a new tab, one page mounted'() {
    await click(`main ${link('/compress-video')}`);
    const now = await state();
    expect(
      now.path === '/compress-video' &&
        now.tabs.length === 1 &&
        now.pages === 1,
      now,
    );
  },

  async 'a sidebar link navigates within the tab'() {
    await click(`main ${link('/compress-video')}`);
    await click(link('/merge-pdfs'));
    const now = await state();
    expect(now.path === '/merge-pdfs' && now.tabs.length === 1, now);
  },

  async 'Cmd+[ and Cmd+] step through the tab’s own history'() {
    await click(`main ${link('/compress-video')}`);
    await click(link('/merge-pdfs'));
    await shortcut('BracketLeft', '[');
    const back = await state();
    await shortcut('BracketRight', ']');
    const forward = await state();
    expect(back.path === '/compress-video' && forward.path === '/merge-pdfs', {
      back,
      forward,
    });
  },

  async 'switching tabs unmounts the page and restores its state'() {
    await click(`main ${link('/merge-pdfs')}`);
    await shortcut('KeyH', 'h');
    await click(`main ${link('/download-video')}`);
    await typeLink('https://example.com/v');
    const download = (await state()).active;
    const [other] = (await state()).tabs;
    await clickTab(other);
    const away = await state();
    const unmounted = !(await run(
      `[...document.querySelectorAll('main input')].some((input) => input.value === 'https://example.com/v')`,
    ));
    await clickTab(download);
    const value = await run(`document.querySelector('${field}')?.value`);
    expect(
      away.path === '/merge-pdfs' &&
        away.pages === 1 &&
        unmounted &&
        value === 'https://example.com/v',
      { away, unmounted, value },
    );
  },

  async 'Home keeps its scroll position across tab switches'() {
    await click(`main ${link('/merge-pdfs')}`);
    const [tab] = (await state()).tabs;
    await shortcut('KeyH', 'h');
    const set = await run(`(() => {
      const area = document.querySelector('main .overflow-y-auto');
      area.scrollTop = 600;
      return area.scrollTop;
    })()`);
    await sleep(200);
    await clickTab(tab);
    await shortcut('KeyH', 'h');
    const top = await run(
      `document.querySelector('main .overflow-y-auto').scrollTop`,
    );
    expect(set > 0 && top === set, { set, top });
  },

  async 'Cmd+Click opens a background tab'() {
    await click(`main ${link('/download-video')}`);
    await click(link('/history'), true);
    const now = await state();
    expect(now.tabs.length === 2 && now.path === '/download-video', now);
  },

  async 'Cmd+W closes a tab and Cmd+Shift+T reopens it afresh'() {
    await click(`main ${link('/download-video')}`);
    await typeLink('https://example.com/v');
    await shortcut('KeyW', 'w');
    const closed = await state();
    await shortcut('KeyT', 't', true);
    const reopened = await state();
    const value = await run(`document.querySelector('${field}')?.value`);
    expect(
      closed.tabs.length === 0 &&
        reopened.path === '/download-video' &&
        value === '',
      { closed, reopened, value },
    );
  },

  async 'reloading keeps every tab, the active one and their history'() {
    // Tab A has two pages of history; B and the History tab are beside it.
    await click(`main ${link('/compress-video')}`);
    await click(link('/merge-pdfs'));
    const a = (await state()).active;
    await shortcut('KeyH', 'h');
    await click(`main ${link('/download-video')}`);
    await click(link('/history'), true);
    // One more tab, closed before the reload, to reopen after it.
    await shortcut('KeyH', 'h');
    await click(`main ${link('/trim-video')}`);
    await shortcut('KeyW', 'w');
    await clickTab(a);
    const before = await state();

    await reload();
    const after = await state();
    await shortcut('BracketLeft', '[');
    const back = await state();
    await shortcut('KeyT', 't', true);
    const reopened = await state();
    expect(
      after.tabs.join() === before.tabs.join() &&
        after.active === a &&
        after.path === '/merge-pdfs' &&
        after.title === 'Merge PDFs' &&
        back.path === '/compress-video' &&
        reopened.path === '/trim-video',
      { before, after, back, reopened },
    );
  },

  async 'Recents leaves out pinned tools'() {
    // Used lately, newest first; Download Video and Merge PDFs are pinned.
    const used = [
      'download-video',
      'compress-video',
      'merge-pdfs',
      'trim-video',
    ];
    await run(`localStorage.setItem('history', JSON.stringify(
      ${JSON.stringify(used)}.map((toolId, at) =>
        ({ id: String(at), toolId, at: Date.now() - at * 1000, items: [] }))))`);
    await reload();
    const lists = await run(`Object.fromEntries(
      [...document.querySelectorAll('aside section')].map((section) => [
        section.querySelector('button').textContent.trim(),
        [...section.querySelectorAll('a')].map((a) => a.getAttribute('href').split('/').pop()),
      ]))`);
    expect(
      lists.Recents?.join() === 'compress-video,trim-video' &&
        lists.Pinned?.includes('download-video') &&
        lists.Pinned?.includes('merge-pdfs'),
      lists,
    );
  },

  async 'a file dropped anywhere on a tool page is added, and the window stays'() {
    await click(`main ${link('/compress-video')}`);
    const file = await tempFile('dropped clip.mp4');
    // Far from the drop zone: at the page's left edge, low down.
    await dropFiles([file]);
    const now = await state();
    const url = await run('location.protocol');
    const text = await pageText();
    expect(
      now.path.startsWith('/compress-video') &&
        url !== 'file:' &&
        text.includes('1 item'),
      { now, url, text: text.slice(0, 300) },
    );
  },

  async 'a drop on Home or History never opens the file'() {
    const file = await tempFile('dropped clip.mp4');
    await dropFiles([file], 400, 400);
    const home = await state();
    const url = await run('location.protocol');
    expect(home.path === '/' && url !== 'file:', { home, url });
  },

  async 'a tab in the background doesn’t take a drop'() {
    await click(`main ${link('/compress-video')}`);
    const [compress] = (await state()).tabs;
    await shortcut('KeyH', 'h');
    await click(`main ${link('/mute-video')}`);
    const file = await tempFile('only here.mp4');
    await dropFiles([file]);
    await clickTab(compress);
    const text = await pageText();
    expect(!text.includes('1 item'), text.slice(0, 300));
  },

  async 'a field pastes text, not files'() {
    await click(`main ${link('/download-video')}`);
    await run(`document.querySelector('${field}').focus()`);
    await send('Input.insertText', { text: 'https://example.com/pasted' });
    await sleep(200);
    const value = await run(`document.querySelector('${field}')?.value`);
    expect(value === 'https://example.com/pasted', value);
  },

  async 'a tab with a file is named after it'() {
    await click(`main ${link('/compress-video')}`);
    const [tab] = (await state()).tabs;
    await dropFiles([await tempFile('holiday.mp4')]);
    const text = await tabText(tab);
    expect(text.includes('holiday.mp4 · Compress'), text);
  },

  async 'a tool opened with a file goes into an empty tab of it'() {
    await click(`main ${link('/compress-video')}`);
    const [first] = (await state()).tabs;
    const sound = await tempFile('sound.mp3');
    // Refused here, it is offered to a tool that takes it, in a new tab.
    await dropFiles([sound]);
    await clickButton('Open in');
    const opened = await state();
    await clickButton('Start Over');
    await clickTab(first);
    await dropFiles([sound]);
    await clickButton('Open in');
    const again = await state();
    expect(
      opened.tabs.length === 2 &&
        again.tabs.length === 2 &&
        again.active === opened.active,
      { opened, again },
    );
  },

  async 'a tab with work in it isn’t reused'() {
    await click(`main ${link('/compress-video')}`);
    const [first] = (await state()).tabs;
    const sound = await tempFile('sound.mp3');
    await dropFiles([sound]);
    await clickButton('Open in');
    const opened = await state();
    await clickTab(first);
    await dropFiles([sound]);
    await clickButton('Open in');
    const again = await state();
    expect(again.tabs.length === 3 && again.active !== opened.active, {
      opened,
      again,
    });
  },

  async 'a run that ends behind another tab leaves a dot until seen'() {
    await click(`main ${link('/compress-video')}`);
    const [tab] = (await state()).tabs;
    await dropFiles([await testVideo()]);
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', {
        type,
        code: 'Enter',
        key: 'Enter',
        modifiers: 4,
        windowsVirtualKeyCode: 13,
      });
    }
    const busy = await until(
      `!!document.querySelector('[data-tab-id="${tab}"] [role="img"]')`,
      10_000,
    );
    await shortcut('KeyH', 'h');
    const dotted = await until(
      `!!document.querySelector('[data-tab-id="${tab}"] [aria-label="Finished"]')`,
      180_000,
    );
    await clickTab(tab);
    const cleared = !(await run(
      `!!document.querySelector('[data-tab-id="${tab}"] [aria-label="Finished"]')`,
    ));
    expect(busy && dotted && cleared, { busy, dotted, cleared });
  },

  async 'reloading on a tool page with one tab comes back on it'() {
    await click(`main ${link('/download-video')}`);
    await reload();
    const now = await state();
    expect(
      now.path === '/download-video' &&
        /Download/.test(now.title) &&
        now.tabs.length === 1,
      now,
    );
  },
};

function expect(passed, detail) {
  if (!passed) throw new Error(JSON.stringify(detail));
}

let failures = 0;
for (const [name, check] of Object.entries(cases)) {
  await fresh();
  try {
    await check();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}
socket.close();
console.log(
  `\n${Object.keys(cases).length - failures} passed, ${failures} failed`,
);
process.exitCode = failures ? 1 : 0;
