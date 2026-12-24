// SPDX-License-Identifier: GPL-3.0-or-later
// Move to Trash on a result's card in the window: it is asked first, and
// what the core says of files it left, also when others went, is shown over
// the window as it came, whole, and answered to the page as an error.
import assert from 'node:assert/strict';
import Module from 'node:module';
import { afterEach, describe, test } from 'node:test';

import {
  leftNote,
  RESULT_GONE,
  RESULTS_IPC,
} from 'offlane-core/shared/results';
import {
  callForPage,
  type MethodTable,
  screenHandlers,
} from '../../main/ipc/adapter';

type Shown = { type: string; message: string };

const shown: Shown[] = [];
let answer = 0;

// Electron isn't here: only its dialog is used by what is tested.
type Load = (request: string, ...rest: unknown[]) => unknown;
const internal = Module as unknown as { _load: Load };
const load = internal._load;
internal._load = function (request, ...rest) {
  if (request !== 'electron') return load.call(this, request, ...rest);
  return {
    app: {},
    clipboard: {},
    dialog: {
      showMessageBox: async (_window: unknown, box: Shown) => {
        shown.push(box);
        return { response: answer };
      },
    },
  };
};
const { registerResults } =
  require('../../main/results') as typeof import('../../main/results');
internal._load = load;

const appOrigin = 'app://bundle/main_window';
const result = { source: 'tool', id: '0b0c7a52-5a0e-4f0e-9d53-4f1f6f0c2d11' };

/** Asks to move the result, with a core that answers as `trash` does. */
async function ask(trash: () => { result: unknown } | { error: string }) {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const calls: string[] = [];
  const registry: MethodTable = {
    has: () => true,
    call: async (name) => {
      calls.push(name);
      if (name === 'results.files') return { result: ['/s/a.png', '/s/b.png'] };
      const said = trash();
      return 'error' in said
        ? { error: { code: -32000, message: said.error } }
        : said;
    },
  };
  const { handleFrom } = screenHandlers({
    ipcMain: {
      handle: (channel: string, handler: never) =>
        void handlers.set(channel, handler),
    } as never,
    appOrigin,
  });
  registerResults(handleFrom, {
    window: () => ({}) as never,
    call: (page, method, params) => callForPage(registry, page, method, params),
  });
  const answered = await handlers.get(RESULTS_IPC.trash)!(
    { sender: { id: 3 }, senderFrame: { url: `${appOrigin}/` } },
    result,
  );
  return { answered, calls };
}

afterEach(() => {
  shown.length = 0;
  answer = 0;
});

describe('moving a result to the Trash from the window', () => {
  const sentences = [
    leftNote({ moved: 1, changed: 2, unknown: 0 }),
    // The longest there is, with files of every kind.
    leftNote({ moved: 1200, changed: 1300, unknown: 1400 }),
    leftNote({ moved: 0, changed: 1, unknown: 0 }),
    leftNote({ moved: 0, changed: 0, unknown: 1 }),
    RESULT_GONE,
  ];
  for (const sentence of sentences) {
    test(`says whole: ${sentence}`, async () => {
      assert.ok(sentence);
      const { answered } = await ask(() => ({ error: sentence }));
      assert.deepEqual(answered, { ok: false, error: { message: sentence } });
      assert.equal(shown.length, 2);
      assert.equal(shown[0]!.message, 'Move 2 files to the Trash?');
      assert.deepEqual(shown[1], { type: 'warning', message: sentence });
    });
  }

  test('says nothing more once they all went', async () => {
    const { answered } = await ask(() => ({ result: true }));
    assert.deepEqual(answered, { ok: true, value: true });
    assert.equal(shown.length, 1);
  });

  test('moves nothing when the person cancels', async () => {
    answer = 1;
    const { answered, calls } = await ask(() => ({ result: true }));
    assert.deepEqual(answered, { ok: true, value: false });
    assert.deepEqual(calls, ['results.files']);
  });
});
