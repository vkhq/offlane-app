import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  createExecutor,
  type ExecutorDeps,
} from '../../../main/launcher/screen/executor';
import type { Effect } from 'offlane-core/shared/launcher/effects';
import { LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';

/** An executor whose screen writes down what it was asked. */
function screen(
  overrides: Partial<ExecutorDeps> = {},
  { visible = false }: { visible?: boolean } = {},
) {
  const done: string[] = [];
  let shows = visible;
  const deps: ExecutorDeps = {
    panel: {
      show: () => {
        shows = true;
        done.push('show');
      },
      hide: async () => {
        shows = false;
        done.push('hide');
      },
      isVisible: () => shows,
      keepOpen: (on) => done.push(`keepOpen ${on}`),
      preview: (file) => done.push(`preview ${file}`),
      dragOut: async (files) => void done.push(`drag ${files.join(',')}`),
    },
    publish: (channel, data) =>
      done.push(`publish ${channel} ${JSON.stringify(data)}`),
    openExternal: async (url) => void done.push(`openExternal ${url}`),
    openPath: async (file) => {
      done.push(`openPath ${file}`);
      return '';
    },
    openIn: async (app, target) => void done.push(`openIn ${app} ${target}`),
    reveal: async (paths) => void done.push(`reveal ${paths.join(',')}`),
    writeText: async (text) => void done.push(`writeText ${text}`),
    writeFiles: async (files) =>
      void done.push(`writeFiles ${files.join(',')}`),
    writeImage: async (png) => void done.push(`writeImage ${png.length}`),
    paste: async (content, back) => {
      done.push(`paste ${JSON.stringify(content)} ${back}`);
      return true;
    },
    expand: async (effect) => {
      done.push(`expand ${effect.erase} ${effect.content.text}`);
      return true;
    },
    airDrop: async (files) => void done.push(`airDrop ${files.join(',')}`),
    openPage: async (request) => void done.push(`openPage ${request.path}`),
    beep: () => done.push('beep'),
    sound: (sound) => done.push(`sound ${sound}`),
    menuBarNote: (text) => done.push(`note ${text}`),
    openWindow: (window) => done.push(`openWindow ${window}`),
    ...overrides,
  };
  return { done, carryOut: createExecutor(deps) };
}

describe('the screen carrying effects out', () => {
  test('each in order, each once the one before is done', async () => {
    const { done, carryOut } = screen();
    await carryOut([
      { kind: 'copy', text: '/Applications/Mail.app' },
      { kind: 'hide' },
      { kind: 'open', path: '/Applications/Mail.app' },
      { kind: 'reveal', paths: ['/a', '/b'] },
      { kind: 'copy', files: ['/a'] },
      { kind: 'copy', png: new Uint8Array(3) },
      { kind: 'quickLook', path: '/a' },
      { kind: 'dragOut', files: ['/a'] },
      { kind: 'openPage', request: { path: '/history' } },
      { kind: 'beep' },
      { kind: 'menuBarNote', text: 'Time’s up: Tea' },
    ]);
    assert.deepEqual(done, [
      'writeText /Applications/Mail.app',
      'hide',
      'openPath /Applications/Mail.app',
      'reveal /a,/b',
      'writeFiles /a',
      'writeImage 3',
      'preview /a',
      'drag /a',
      'openPage /history',
      'beep',
      'note Time’s up: Tea',
    ]);
  });

  test('a picture copied over the connection arrives whole', async () => {
    const copied: number[][] = [];
    const { carryOut } = screen({
      writeImage: async (png) => void copied.push([...png]),
    });
    const sent = (png: unknown): Effect[] =>
      JSON.parse(JSON.stringify([{ kind: 'copy', png }]));
    await carryOut(sent(Buffer.from([137, 80, 78, 71])));
    assert.deepEqual(copied, [[137, 80, 78, 71]]);
    // Nothing in it, or not bytes at all: an error, never "Copied".
    for (const png of [Buffer.alloc(0), {}, null, 'iVBORw0']) {
      await assert.rejects(carryOut(sent(png)), /couldn’t be read/);
    }
    assert.equal(copied.length, 1);
  });

  test('a typed expansion, files offered to AirDrop and a sound', async () => {
    const { done, carryOut } = screen();
    const pasted = await carryOut([
      { kind: 'sound', sound: 'listen-stop' },
      { kind: 'airDrop', files: ['/a', '/b'] },
      { kind: 'expand', erase: 4, content: { text: 'Hello' } },
    ]);
    assert.equal(pasted, true);
    assert.deepEqual(done, [
      'sound listen-stop',
      'airDrop /a,/b',
      'expand 4 Hello',
    ]);
  });

  test('a link opens as a link, and in the app named, if one is', async () => {
    const { done, carryOut } = screen();
    await carryOut([
      { kind: 'open', url: 'https://example.com/' },
      { kind: 'open', url: 'https://example.com/', app: '/Applications/X.app' },
      { kind: 'open', path: '/f', app: '/Applications/X.app' },
    ]);
    assert.deepEqual(done, [
      'openExternal https://example.com/',
      'openIn /Applications/X.app https://example.com/',
      'openIn /Applications/X.app /f',
    ]);
  });

  test('a file that can’t be opened fails with why, and stops the rest', async () => {
    const { done, carryOut } = screen({
      openPath: async () => 'No application knows how to open it',
    });
    await assert.rejects(
      carryOut([
        { kind: 'hide' },
        { kind: 'open', path: '/f' },
        { kind: 'copy', text: 'never' },
      ]),
      /No application knows/,
    );
    assert.deepEqual(done, ['hide']);
  });

  test('show only when hidden; a toast only while it shows', async () => {
    const hidden = screen();
    await hidden.carryOut([{ kind: 'toast', text: 'Hi' }, { kind: 'show' }]);
    assert.deepEqual(hidden.done, ['show']);
    const showing = screen({}, { visible: true });
    await showing.carryOut([{ kind: 'show' }, { kind: 'toast', text: 'Hi' }]);
    assert.deepEqual(showing.done, [
      `publish ${LAUNCHER_IPC.context} {"note":"Hi"}`,
    ]);
  });

  test('a view pushed for a hotkey shows the panel first', async () => {
    const { done, carryOut } = screen();
    await carryOut([
      {
        kind: 'pushView',
        viewId: 'v1',
        view: { type: 'detail', title: 'T', markdown: '' },
      },
      { kind: 'keepOpen' },
    ]);
    assert.equal(done[0], 'show');
    assert.match(done[1] ?? '', /^publish launcher:push-view /);
    assert.equal(done[2], 'keepOpen true');
  });

  test('a view pushed with a button to press says which, and nothing else', async () => {
    const view = { type: 'detail', title: 'T', markdown: '' } as const;
    const { done, carryOut } = screen();
    await carryOut([{ kind: 'pushView', viewId: 'v1', view, press: 'file' }]);
    assert.equal(
      done[1],
      `publish ${LAUNCHER_IPC.pushView} ${JSON.stringify({ viewId: 'v1', view, press: 'file' })}`,
    );
    // One that isn't a short name is left out: the view shows as it is.
    const odd = screen();
    await odd.carryOut([
      { kind: 'pushView', viewId: 'v2', view, press: 7 as never },
    ]);
    assert.equal(
      odd.done[1],
      `publish ${LAUNCHER_IPC.pushView} ${JSON.stringify({ viewId: 'v2', view })}`,
    );
  });

  test('a paste answers whether it was made', async () => {
    const { carryOut } = screen({ paste: async () => false });
    assert.equal(
      await carryOut([
        { kind: 'paste', content: { text: 'x' }, cursorBack: 2 },
      ]),
      false,
    );
    const pasted = screen();
    assert.equal(
      await pasted.carryOut([
        { kind: 'paste', content: { text: 'x' }, cursorBack: 2 },
      ]),
      true,
    );
    assert.deepEqual(pasted.done, ['paste {"text":"x"} 2']);
  });

  test('one of the app’s windows opens once for each effect', async () => {
    const { done, carryOut } = screen();
    await carryOut([
      { kind: 'hide' },
      { kind: 'openWindow', window: 'activity' },
    ]);
    await carryOut([{ kind: 'openWindow', window: 'tidy' }]);
    assert.deepEqual(done, ['hide', 'openWindow activity', 'openWindow tidy']);
  });

  test('nothing to do is done', async () => {
    const { done, carryOut } = screen();
    assert.equal(await carryOut([]), true);
    assert.deepEqual(done, []);
  });
});
