// SPDX-License-Identifier: GPL-3.0-or-later
// The three tools that show a preview draw it from the answer as it really
// comes: bytes that have been through JSON, made bytes again by main. Where
// there is no preview, each says so on the page, and that the run can still
// be saved. One given up, as an option changes or the page goes, is
// cancelled there and then, and its answer never shown.
//
// There is no browser here, so each is drawn into a small fake page. Its
// ImageDecoder and pictures refuse what isn't bytes, as Chromium's do.
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { beforeEach, describe, test } from 'node:test';

import { act, type ComponentType, createElement } from 'react';

import { callForPage, type MethodTable } from '../../main/ipc/adapter';
import { inPieces } from '../../main/ipc/pieces';
import { TOO_LARGE } from '../../renderer/toolkit/previewTries';
import { FakeDocument, FakeElement } from './fakePage';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here.
const list = require.resolve('../../renderer/tools');
const none = new Module(list);
none.filename = list;
none.loaded = true;
none.exports = { tools: [] };
require.cache[list] = none;
// Nor are the fonts' styles.
require.extensions['.css'] = (module) => void (module.exports = {});

/** The least that is a GIF: its header, one pixel and its end. */
const gif = Uint8Array.from(
  Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAACAkQBADs=', 'base64'),
);
const jpeg = Uint8Array.from({ length: 70_000 }, (_, at) => (at * 31) % 256);

/** What the pictures drawn here were made of. */
let drawnFrom: Uint8Array[];

class FakeImageDecoder {
  tracks = { ready: Promise.resolve(), selectedTrack: { frameCount: 1 } };
  completed = Promise.resolve();
  constructor({ data }: { data: unknown }) {
    if (!(data instanceof Uint8Array)) {
      throw new TypeError('The provided value is not of type ArrayBuffer');
    }
    drawnFrom.push(data);
  }
  async decode() {
    const image = { displayWidth: 320, displayHeight: 180, duration: 100_000 };
    return { image: { ...image, close() {} } };
  }
  close() {}
}

let page: FakeDocument;

beforeEach(() => {
  page = new FakeDocument();
  drawnFrom = [];
  const view = {
    document: page,
    usage: {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
  };
  page.defaultView = view;
  Object.assign(FakeElement.prototype, {
    getContext: () => ({ clearRect() {}, drawImage() {} }),
    toDataURL: () => 'data:image/png;base64,half',
  });
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    ImageDecoder: FakeImageDecoder,
    createImageBitmap: async (blob: Blob) => {
      drawnFrom.push(new Uint8Array(await blob.arrayBuffer()));
      return { width: 640, height: 240, close() {} };
    },
    ResizeObserver: class {
      constructor(private told: (entries: unknown[]) => void) {}
      observe() {
        this.told([{ contentRect: { width: 528 } }]);
      }
      disconnect() {}
    },
  });
});

/** Draws a preview whose core answers with what `answer` gives, once it has
 *  been through JSON and main. */
async function preview(
  Preview: ComponentType<never>,
  values: Record<string, unknown>,
  answer: () => unknown,
) {
  const table: MethodTable = {
    has: () => true,
    call: async () => {
      try {
        return { result: JSON.parse(JSON.stringify(answer())) as unknown };
      } catch (error) {
        return { error: { code: -32000, message: (error as Error).message } };
      }
    },
  };
  Object.assign(globalThis.window, {
    tools: {
      makePreview: () =>
        callForPage(inPieces(table), { id: 1 }, 'jobs.makePreview', {}),
      cancelPreview: async () => {},
      onPreviewProgress: () => () => {},
    },
  });
  const { createRoot } = await import('react-dom/client');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () =>
    root.render(
      createElement(Preview as ComponentType<Record<string, unknown>>, {
        toolId: 'tool',
        media: { token: 'film' },
        files: [{}],
        values,
        attachments: {},
      }),
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 650)));
  return { box, done: () => act(async () => root.unmount()) };
}

const tooLarge = () => {
  throw new Error(TOO_LARGE);
};

/** What the page says of itself, as a status, where it is. */
const said = (box: FakeElement) =>
  box.querySelector('[role="status"]')?.textContent;

describe('Video to GIF’s preview', async () => {
  const { GifPreview } = await import('../../renderer/toolkit/GifPreview');
  const values = { width: '320 px', frameRate: '10 fps', start: 0, end: 1 };

  test('is drawn from bytes that came as JSON', async () => {
    const { box, done } = await preview(GifPreview, values, () => ({
      bytes: gif,
      size: gif.length,
    }));
    assert.deepEqual(drawnFrom, [gif]);
    assert.match(box.textContent, /320 × 180 px/);
    await done();
  });

  test('says there is none for what isn’t bytes, or is too large', async () => {
    for (const answer of [() => ({ bytes: 'GIF89a', size: 6 }), tooLarge]) {
      const { box, done } = await preview(GifPreview, values, answer);
      assert.equal(
        box.textContent,
        'The preview couldn’t be made. The GIF can still be saved.',
      );
      await done();
    }
  });

  test('says so where the decoder won’t take it, and stays', async (t) => {
    t.mock.method(console, 'warn', () => {});
    Object.assign(globalThis, {
      ImageDecoder: class {
        constructor() {
          throw new TypeError('Failed to construct ‘ImageDecoder’');
        }
      },
    });
    const { box, done } = await preview(GifPreview, values, () => ({
      bytes: gif,
      size: gif.length,
    }));
    assert.equal(
      box.textContent,
      'The preview couldn’t be made. The GIF can still be saved.',
    );
    await done();
  });
});

describe('Burn In Subtitles’ preview', async () => {
  const { SubtitlePreview } =
    await import('../../tools/video/burn-in-subtitles/SubtitlePreview');
  const values = { subtitles: 'Transcribe' };

  test('is drawn from bytes that came as JSON', async () => {
    const { box, done } = await preview(SubtitlePreview, values, () => ({
      bytes: jpeg,
      size: jpeg.length,
    }));
    const [head, body] = (
      box.querySelector('img')?.getAttribute('src') ?? ''
    ).split(',');
    assert.equal(head, 'data:image/jpeg;base64');
    // Not compared as one, as a failure would print it all.
    assert.ok(Buffer.from(body ?? '', 'base64').equals(jpeg));
    await done();
  });

  test('says there is none for one too large', async () => {
    const { box, done } = await preview(SubtitlePreview, values, tooLarge);
    assert.equal(
      box.textContent,
      'The preview couldn’t be made. The video can still be saved.',
    );
    await done();
  });
});

describe('Remove Background’s preview', async () => {
  const { CutoutPreview } =
    await import('../../tools/images/remove-background/CutoutPreview');

  test('is drawn from bytes that came as JSON', async () => {
    const { box, done } = await preview(CutoutPreview, {}, () => ({
      bytes: jpeg,
      size: jpeg.length,
    }));
    assert.equal(drawnFrom.length, 1);
    assert.ok(Buffer.from(drawnFrom[0]!).equals(jpeg));
    assert.equal(box.querySelectorAll('img').length, 2);
    assert.equal(said(box), undefined);
    await done();
  });

  test('says there is none in a space large enough to read it in', async () => {
    const { box, done } = await preview(CutoutPreview, {}, tooLarge);
    assert.equal(
      said(box),
      'The preview couldn’t be made. The result can still be saved.',
    );
    // The space is the column's own width, not a picture's size, which was
    // 4 by 3 pixels while there was none and hid the words.
    const space = box.querySelector('[role="status"]')!;
    assert.match(space.getAttribute('class') ?? '', /\bw-full\b/);
    assert.equal(box.querySelector('[role="group"]'), null);
    await done();
  });

  test('gives a reason of the tool’s own as it is', async () => {
    const { box, done } = await preview(CutoutPreview, {}, () => {
      throw new Error('No subject was found.');
    });
    assert.equal(said(box), 'No subject was found.');
    await done();
  });
});

describe('A preview given up', async () => {
  const { GifPreview } = await import('../../renderer/toolkit/GifPreview');
  const settled = () =>
    act(async () => new Promise((resolve) => setTimeout(resolve, 650)));
  /** Bytes of several MB, told apart by what they are filled with. */
  const large = (fill: number) => new Uint8Array(6 * 1024 * 1024).fill(fill);

  /** Video to GIF's preview on a page whose core answers when told to. */
  async function drawn() {
    type Answer = { bytes: Uint8Array; size: number };
    const made: {
      id: string;
      values: Record<string, unknown>;
      answer: (bytes: Uint8Array) => Promise<void>;
      fail: (words: string) => Promise<void>;
    }[] = [];
    const cancelled: string[] = [];
    let tell: (progress: { id: string; percent: number }) => void = () => {};
    Object.assign(globalThis.window, {
      tools: {
        makePreview: (
          id: string,
          _tool: string,
          _media: unknown,
          values: Record<string, unknown>,
        ) =>
          new Promise<Answer>((resolve, reject) => {
            made.push({
              id,
              values,
              answer: (bytes) =>
                act(async () => resolve({ bytes, size: bytes.length })),
              fail: (words) => act(async () => reject(new Error(words))),
            });
          }),
        cancelPreview: async (id: string) => void cancelled.push(id),
        onPreviewProgress: (told: typeof tell) => {
          tell = told;
          return () => {};
        },
      },
    });
    const { createRoot } = await import('react-dom/client');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    const media = { source: 'file', token: 'film' };
    const show = (end: number) =>
      act(async () =>
        root.render(
          createElement(GifPreview as ComponentType<Record<string, unknown>>, {
            toolId: 'video-to-gif',
            media,
            files: [{}],
            values: { width: '640 px', frameRate: '15 fps', start: 0, end },
            attachments: {},
          }),
        ),
      );
    return {
      box,
      made,
      cancelled,
      show,
      progress: (id: string, percent: number) =>
        act(async () => tell({ id, percent })),
      leave: () => act(async () => root.unmount()),
    };
  }

  test('one of several MB is shown as chosen, with nothing smaller tried', async () => {
    const { box, made, cancelled, show, leave } = await drawn();
    await show(8);
    await settled();
    await made[0]!.answer(large(1));
    assert.equal(made.length, 1);
    assert.equal(drawnFrom.length, 1);
    assert.equal(drawnFrom[0]!.length, 6 * 1024 * 1024);
    assert.match(box.textContent, /320 × 180 px/);
    await leave();
    // It was whole: there was nothing left to cancel.
    assert.deepEqual(cancelled, []);
  });

  test('an option changed cancels it at once, and only the next is shown', async () => {
    const { box, made, cancelled, show, progress, leave } = await drawn();
    await show(8);
    await settled();
    await show(4);
    assert.deepEqual(cancelled, [made[0]!.id]);
    // Its answer and its progress come all the same, and are dropped.
    await made[0]!.answer(large(1));
    await progress(made[0]!.id, 73);
    assert.equal(drawnFrom.length, 0);
    assert.doesNotMatch(box.textContent, /73%/);

    await settled();
    assert.equal(made.length, 2);
    assert.notEqual(made[1]!.id, made[0]!.id);
    await progress(made[1]!.id, 41);
    assert.match(box.textContent, /41%/);
    await made[1]!.answer(large(2));
    assert.deepEqual(
      drawnFrom.map((bytes) => bytes[0]),
      [2],
    );
    assert.deepEqual(cancelled, [made[0]!.id]);
    await leave();
  });

  test('the page going cancels it, and nothing more is made', async () => {
    const { made, cancelled, show, leave } = await drawn();
    await show(8);
    await settled();
    await leave();
    assert.deepEqual(cancelled, [made[0]!.id]);
    // Even one that was too large, which would have been tried smaller.
    await made[0]!.fail(TOO_LARGE);
    await settled();
    assert.equal(made.length, 1);
    assert.equal(drawnFrom.length, 0);
  });

  test('the page going before the options rest makes none', async () => {
    const { made, cancelled, show, leave } = await drawn();
    await show(8);
    await leave();
    await settled();
    assert.equal(made.length, 0);
    assert.deepEqual(cancelled, []);
  });

  test('one the core stopped itself says there is none, and stops waiting', async () => {
    const { box, made, show, leave } = await drawn();
    await show(8);
    await settled();
    await made[0]!.fail('Cancelled');
    assert.equal(
      box.textContent,
      'The preview couldn’t be made. The GIF can still be saved.',
    );
    await leave();
  });

  test('one too large is tried smaller, with an id of its own', async () => {
    const { box, made, cancelled, show, leave } = await drawn();
    await show(8);
    await settled();
    await made[0]!.fail(TOO_LARGE);
    assert.equal(made.length, 2);
    assert.notEqual(made[1]!.id, made[0]!.id);
    assert.equal(made[1]!.values.width, '320 px');
    await made[1]!.answer(gif);
    assert.match(box.textContent, /Shown at most 320 px wide/);
    await leave();
    assert.deepEqual(cancelled, []);
  });
});
