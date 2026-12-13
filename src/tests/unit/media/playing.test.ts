// SPDX-License-Identifier: GPL-3.0-or-later
// The player's channels: each asks the core to make a file playable, as
// the page that asked, by a reference the core checks, and gives the page
// what `played` makes of the answer. What a page may not ask for is
// refused before anything is asked of the core.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { pageOf } from 'offlane-core/shared/core/owner';
import { IPC } from 'offlane-core/shared/ipc';
import type { PlaybackSource } from 'offlane-core/shared/types';
import type { MethodTable } from '../../../main/ipc/adapter';
import {
  editorFile,
  pictureBytes,
  registerPlaying,
  trackOf,
} from '../../../main/media/playing';

const JOB = '0b5c4ad3-8a59-4d84-9e5c-0f1d2b6a7c11';
const MAIN = 4;

type Call = { name: string; page: string; params: unknown };

describe('the player’s channels', () => {
  let root: string;
  let saved: string;

  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-playing-')));
    saved = path.join(root, 'video.mp4');
    writeFileSync(saved, 'video');
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  /** The channels, over a core that answers as `answers` says. */
  function channels(answers: Record<string, unknown> = {}) {
    const calls: Call[] = [];
    const given: { page: number; answer: unknown }[] = [];
    const handlers = new Map<
      string,
      (page: { id: number }, ...args: unknown[]) => unknown
    >();
    const registry: MethodTable = {
      has: () => true,
      call: async (name, ctx, params) => {
        calls.push({ name, page: pageOf(ctx.owner), params });
        return {
          result: Object.hasOwn(answers, name)
            ? answers[name]
            : name === 'media.prepare'
              ? { prepared: 'direct' }
              : null,
        };
      },
    };
    registerPlaying({
      handleFrom: (channel, fn) =>
        handlers.set(
          channel,
          fn as (page: { id: number }, ...args: unknown[]) => unknown,
        ),
      registry,
      played: (page, answer) => {
        given.push({ page: page.id, answer });
        return { url: `media://job/${page.id}` } as PlaybackSource;
      },
      mainPage: () => MAIN,
    });
    const send = (channel: string, page: number, ...args: unknown[]) =>
      Promise.resolve().then(() =>
        handlers.get(channel)!({ id: page }, ...args),
      );
    return { calls, given, send };
  }

  const prepares = (calls: Call[]) =>
    calls.filter((call) => call.name === 'media.prepare');

  test('an editor’s file goes by its reference, only its own fields', async () => {
    const { calls, given, send } = channels();
    const answer = await send(IPC.mediaPlay, MAIN, {
      source: 'file',
      token: 'tok',
      path: '/etc/passwd',
    });
    assert.deepEqual(answer, { url: `media://job/${MAIN}` });
    assert.deepEqual(prepares(calls), [
      {
        name: 'media.prepare',
        page: String(MAIN),
        params: {
          media: { source: 'file', token: 'tok' },
          track: 0,
          alone: false,
        },
      },
    ]);
    assert.deepEqual(given, [{ page: MAIN, answer: { prepared: 'direct' } }]);
  });

  test('the file a run was made from can’t be named as an editor’s', async () => {
    const { calls, send } = channels();
    for (const channel of [
      IPC.mediaPlay,
      IPC.mediaPicture,
      IPC.mediaCancelPlay,
      IPC.mediaPlayTrack,
    ]) {
      await assert.rejects(
        send(channel, MAIN, { source: 'original', jobId: JOB }, 0),
      );
      await assert.rejects(send(channel, MAIN, null, 0));
      await assert.rejects(send(channel, MAIN, 'file', 0));
    }
    assert.deepEqual(calls, []);
  });

  test('a picture is its bytes and its kind, and never its path', async () => {
    const file = path.join(root, 'shot.png');
    writeFileSync(file, 'png bytes');
    const { calls, send } = channels({
      'media.picture': { path: file, type: 'image/png' },
    });
    const ref = { source: 'file', token: 'tok' };
    const got = (await send(IPC.mediaPicture, MAIN, {
      ...ref,
      path: '/etc/passwd',
    })) as { bytes: Uint8Array; type: string };
    assert.deepEqual(Object.keys(got).sort(), ['bytes', 'type']);
    assert.equal(Buffer.from(got.bytes).toString(), 'png bytes');
    assert.equal(got.type, 'image/png');
    assert.deepEqual(calls, [
      { name: 'media.picture', page: String(MAIN), params: { media: ref } },
    ]);
  });

  test('a picture that is gone, or an answer that isn’t one, is refused', async () => {
    for (const answer of [
      null,
      { path: path.join(root, 'gone.png'), type: 'image/png' },
      { path: 'shot.png', type: 'image/png' },
      { path: path.join(root, 'shot.png'), type: 'text/html' },
    ]) {
      await assert.rejects(pictureBytes(answer), /picture|available/);
    }
  });

  test('one track heard alone, by its number; a wrong number asks nothing', async () => {
    const { calls, send } = channels();
    const ref = { source: 'tool', jobId: JOB, index: 1 };
    await send(IPC.mediaPlayTrack, MAIN, ref, 2);
    assert.deepEqual(prepares(calls)[0].params, {
      media: ref,
      track: 2,
      alone: true,
    });
    for (const track of [-1, 1.5, '2', null]) {
      await assert.rejects(send(IPC.mediaPlayTrack, MAIN, ref, track));
    }
    assert.equal(calls.length, 1);
  });

  test('stopping is the page’s own: as that page, by the same reference', async () => {
    const { calls, send } = channels();
    await send(IPC.mediaCancelPlay, 9, { source: 'file', token: 'tok' });
    await send(IPC.cancelPlayback, 9, JOB);
    await send(IPC.toolsCancelPlayback, 9, JOB);
    await send(IPC.toolsCancelSource, 9, JOB);
    assert.deepEqual(calls, [
      {
        name: 'media.cancel',
        page: '9',
        params: { media: { source: 'file', token: 'tok' } },
      },
      {
        name: 'media.cancel',
        page: '9',
        params: { media: { source: 'download', jobId: JOB, index: 0 } },
      },
      {
        name: 'media.cancel',
        page: '9',
        params: { media: { source: 'tool', jobId: JOB, index: 0 } },
      },
      {
        name: 'media.cancel',
        page: '9',
        params: { media: { source: 'original', jobId: JOB } },
      },
    ]);
    await assert.rejects(send(IPC.cancelPlayback, 9, '../x'));
    assert.equal(calls.length, 4);
  });

  test('a finished download plays, with the track asked for', async () => {
    const { calls, send } = channels({
      'dl.outputPath': { path: saved, completed: true },
    });
    await send(IPC.preparePlayback, MAIN, JOB, 1);
    await send(IPC.preparePlayback, MAIN, JOB, -3);
    assert.deepEqual(
      prepares(calls).map((call) => call.params),
      [
        {
          media: { source: 'download', jobId: JOB, index: 0 },
          track: 1,
          alone: false,
        },
        {
          media: { source: 'download', jobId: JOB, index: 0 },
          track: 0,
          alone: false,
        },
      ],
    );
  });

  test('a download not finished, or gone from where it was saved, asks nothing more', async () => {
    const unfinished = channels({
      'dl.outputPath': { path: saved, completed: false },
    });
    await assert.rejects(
      unfinished.send(IPC.preparePlayback, MAIN, JOB),
      /has not finished/,
    );
    assert.deepEqual(prepares(unfinished.calls), []);
    const gone = channels({
      'dl.outputPath': { path: path.join(root, 'gone.mp4'), completed: true },
    });
    await assert.rejects(
      gone.send(IPC.preparePlayback, MAIN, JOB),
      /no longer where it was saved/,
    );
    assert.deepEqual(prepares(gone.calls), []);
  });

  test('a tool’s output plays once it is there', async () => {
    const ready = channels({ 'jobs.outputPath': saved });
    await ready.send(IPC.toolsPreparePlayback, MAIN, JOB, 2);
    assert.deepEqual(prepares(ready.calls)[0].params, {
      media: { source: 'tool', jobId: JOB, index: 0 },
      track: 2,
      alone: false,
    });
    const notYet = channels({ 'jobs.outputPath': null });
    await assert.rejects(
      notYet.send(IPC.toolsPreparePlayback, MAIN, JOB),
      /not ready yet/,
    );
    assert.deepEqual(prepares(notYet.calls), []);
    await assert.rejects(ready.send(IPC.toolsPreparePlayback, MAIN, 'nope'));
  });

  test('the file a run was made from plays for the main window’s page only', async () => {
    const { calls, send } = channels();
    await assert.rejects(send(IPC.toolsPlaySource, 9, JOB), /Forbidden/);
    assert.deepEqual(calls, []);
    await send(IPC.toolsPlaySource, MAIN, JOB);
    assert.deepEqual(prepares(calls)[0].params, {
      media: { source: 'original', jobId: JOB },
      track: 0,
      alone: false,
    });
  });

  test('the core’s refusal is the page’s', async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    registerPlaying({
      handleFrom: (channel, fn) =>
        handlers.set(channel, fn as (...args: unknown[]) => unknown),
      registry: {
        has: () => true,
        call: async () => ({
          error: { code: -32000, message: 'That file is no longer available.' },
        }),
      },
      played: () => {
        throw new Error('never');
      },
      mainPage: () => MAIN,
    });
    await assert.rejects(
      Promise.resolve(
        handlers.get(IPC.mediaPlay)!(
          { id: MAIN },
          { source: 'file', token: 't' },
        ),
      ),
      /no longer available/,
    );
  });
});

describe('what a page names', () => {
  test('a track is a whole number from 0, or the first', () => {
    assert.equal(trackOf(3), 3);
    assert.equal(trackOf(0), 0);
    for (const wrong of [-1, 1.5, '1', null, undefined, NaN]) {
      assert.equal(trackOf(wrong), 0);
    }
  });

  test('an editor’s file keeps only what names it', () => {
    assert.deepEqual(editorFile({ source: 'file', token: 't', jobId: JOB }), {
      source: 'file',
      token: 't',
    });
    assert.deepEqual(
      editorFile({ source: 'download', jobId: JOB, index: 0, token: 't' }),
      { source: 'download', jobId: JOB, index: 0 },
    );
    assert.throws(() => editorFile({ source: 'original', jobId: JOB }));
    assert.throws(() => editorFile({ source: 'path', path: '/x' }));
  });
});
