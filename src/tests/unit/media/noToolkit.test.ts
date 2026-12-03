// SPDX-License-Identifier: GPL-3.0-or-later
// macOS's engine needs no download: on it, Replace Audio, Burn In Subtitles
// (from a file and heard from the video), Record Audio and Transcribe run
// with no Media toolkit and never ask for FFmpeg, measuring and taking out
// sound with the Mac helper (the fake one here) and converting with
// afconvert (a fake). On FFmpeg's engine, or where only it can read the
// file, the run is refused for the toolkit in the words it always was.
// Which toolkits a run, a page and a launcher row need is worked out here
// too, without running anything.
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';

import { Engines, setEngines } from '../../../main/engines';
import { HelperRunner } from '../../../main/helper/run';
import { setAfconvert } from '../../../main/media/afconvert';
import { type ToolHandler, ToolQueue } from '../../../main/tools/queue';
import { ToolkitMissingError } from '../../../main/toolkits/store';
import { pageToolkits } from '../../../renderer/toolkit/readiness';
import {
  type EngineArea,
  type EngineOffer,
  MACOS,
  engineOffers,
} from 'offlane-core/shared/engines';
import type { Capabilities } from 'offlane-core/shared/helper/protocol';
import type { MacState } from 'offlane-core/shared/helper/reasons';
import { launchEngine } from 'offlane-core/shared/launcher/cantRun';
import {
  type EngineFiles,
  ffmpegTakesSound,
  freeOfFfmpeg,
  macosTakesSound,
  runToolkits,
  toolkitsForRun,
} from 'offlane-core/shared/media/engines';
import type { ToolkitId } from 'offlane-core/shared/toolkits';
import type { ToolJob } from 'offlane-core/shared/tools';
import recordAudio from '../../../tools/audio/record-audio/handler';
import transcribe from '../../../tools/text/transcribe/handler';
import burnInSubtitles from '../../../tools/video/burn-in-subtitles/handler';
import { options as replaceOptions } from 'offlane-core/tools/video/replace-audio/options';
import replaceAudio from '../../../tools/video/replace-audio/handler';
import { freshDir, srt } from '../../fixtures/texts';

const fakeHelper = path.resolve(__dirname, '../../fakes/helper.mjs');

/** A Mac with macOS 27 whose helper answered: speech in English is on
 *  it, as the fake helper says. */
const speechMac: MacState = {
  status: 'known',
  capabilities: {
    macos: '27.0.1',
    text: { available: true, languages: ['en-US'] },
    subject: { available: true },
    speech: {
      available: true,
      languages: ['en-US', 'fr-FR'],
      installed: ['en-US'],
    },
    translation: { available: false, languages: [] },
    model: { availability: 'unsupported-os', contextSize: null },
  } satisfies Capabilities,
};

/** A Mac with macOS 15, too old to hear speech. */
const oldMac: MacState = {
  status: 'known',
  capabilities: {
    ...(speechMac as { capabilities: Capabilities }).capabilities,
    macos: '15.5',
    speech: { available: false, languages: [], installed: [] },
  },
};

const files = (
  inputs: string[],
  attachments: Record<string, string> = {},
): EngineFiles => ({ inputs, attachments });

const none = files([]);

/** The engines `area` offers on `mac`, with the Media toolkit offered
 *  (`installed` or not) and nothing else downloaded. */
function offers(
  area: EngineArea,
  mac: MacState = speechMac,
  installed = false,
): EngineOffer[] {
  return engineOffers(area, 'Tool', {
    mac,
    part: () => null,
    installed: () => null,
    toolkit: () => ({ installed: installed ? 0 : null, offered: 30_000_000 }),
  });
}

const offer = (area: EngineArea, id: string, mac?: MacState, ok?: boolean) =>
  offers(area, mac, ok).find((one) => one.id === id)!;

describe('the toolkits a run needs', () => {
  const media: ToolkitId[] = ['media'];

  test('none on macOS’s media engine, the Media toolkit on FFmpeg’s', () => {
    assert.deepEqual(runToolkits(media, offer('media', MACOS), none), []);
    assert.deepEqual(
      runToolkits(media, offer('media', 'ffmpeg', speechMac, true), none),
      ['media'],
    );
    // Only the Media toolkit is left out: another the tool names stays.
    assert.deepEqual(
      runToolkits(['media', 'ocr'], offer('media', MACOS), none),
      ['ocr'],
    );
  });

  test('a tool with no Engine option needs what its manifest names', () => {
    assert.deepEqual(runToolkits(media, null, none), ['media']);
    assert.equal(freeOfFfmpeg(null, none), false);
  });

  test('speech on macOS needs none where macOS takes out the sound', () => {
    const mac = offer('speech', MACOS);
    for (const name of ['talk.mp4', 'TALK.MOV', 'a.m4v', 'memo.m4a', 'b.wav']) {
      assert.equal(macosTakesSound(name), true, name);
      assert.deepEqual(runToolkits(media, mac, files([name])), [], name);
    }
    // FFmpeg takes it out of anything else.
    for (const name of ['talk.mkv', 'talk.webm', 'voice.opus', 'a.avi', 'x']) {
      assert.equal(macosTakesSound(name), false, name);
      assert.deepEqual(runToolkits(media, mac, files([name])), ['media']);
    }
    assert.deepEqual(runToolkits(media, mac, files(['a.mp4', 'b.mkv'])), [
      'media',
    ]);
  });

  test('why FFmpeg takes the sound out, in words', () => {
    assert.equal(ffmpegTakesSound(['a.mp4', 'b.m4a']), null);
    assert.equal(
      ffmpegTakesSound(['a.mp4', 'Lecture.MKV']),
      'macOS can’t take the sound out of MKV files, so FFmpeg does.',
    );
    // A name with no plain extension isn't repeated.
    assert.equal(
      ffmpegTakesSound(['notes', 'a.<script>']),
      'macOS can’t take the sound out of this file, so FFmpeg does.',
    );
  });

  test('an engine that can’t run leaves the way on to one that needs it', () => {
    const all = offers('media', { status: 'unknown' });
    const unknown = all.find((one) => one.id === MACOS)!;
    assert.equal(unknown.ready, false);
    assert.deepEqual(toolkitsForRun(media, unknown, none, all), ['media']);
    const ready = offers('media');
    assert.deepEqual(
      toolkitsForRun(
        media,
        ready.find((one) => one.id === MACOS)!,
        none,
        ready,
      ),
      [],
    );
  });

  test('with no other engine, a toolkit would change nothing', () => {
    // Speech on a Mac too old for it, and no download offered.
    const old = oldMac;
    const only = offers('speech', old);
    assert.deepEqual(
      only.map((one) => [one.id, one.ready]),
      [[MACOS, false]],
    );
    assert.deepEqual(toolkitsForRun(media, only[0], none, only), []);
    assert.deepEqual(pageToolkits(media, only), []);
  });
});

describe('what a page and the lists say a tool needs', () => {
  const media: ToolkitId[] = ['media'];

  test('a tool with no Engine option: its manifest’s toolkits', () => {
    assert.deepEqual(pageToolkits(media, []), ['media']);
  });

  test('macOS’s engine able to run: none', () => {
    assert.deepEqual(pageToolkits(media, offers('media')), []);
    assert.deepEqual(pageToolkits(media, offers('speech')), []);
  });

  test('while the Mac is being asked, none flashes up', () => {
    assert.deepEqual(
      pageToolkits(media, offers('media', { status: 'checking' })),
      [],
    );
  });

  test('macOS’s engine unable to run: the toolkit FFmpeg comes in', () => {
    assert.deepEqual(
      pageToolkits(media, offers('media', { status: 'unknown' })),
      ['media'],
    );
    // Installed, FFmpeg runs first, and its toolkit is there.
    assert.deepEqual(
      pageToolkits(media, offers('media', { status: 'unknown' }, true)),
      ['media'],
    );
  });
});

describe('the engine a launcher row would use', () => {
  const base = {
    toolId: 'replace-audio',
    options: replaceOptions,
    offers: offers('media'),
  };

  test('the remembered one, else the first', () => {
    assert.equal(
      launchEngine({ ...base, values: null, names: ['a.mp4'] })?.id,
      MACOS,
    );
    assert.equal(
      launchEngine({
        ...base,
        offers: offers('media', speechMac, true),
        values: { engine: 'ffmpeg' },
        names: ['a.mp4'],
      })?.id,
      'ffmpeg',
    );
  });

  test('for a file macOS can’t read, its engine is held back', () => {
    const engine = launchEngine({
      ...base,
      values: { engine: MACOS },
      names: ['a.mkv'],
    });
    assert.equal(engine?.id, MACOS);
    assert.equal(engine?.ready, false);
    assert.deepEqual(toolkitsForRun(['media'], engine, none, base.offers), [
      'media',
    ]);
  });

  test('a tool with no Engine option has none', () => {
    assert.equal(
      launchEngine({ ...base, options: {}, values: null, names: [] }),
      null,
    );
  });
});

// ---- Runs with no Media toolkit installed ----

const handlers = new Map<string, ToolHandler>([
  ['replace-audio', replaceAudio as unknown as ToolHandler],
  ['burn-in-subtitles', burnInSubtitles as unknown as ToolHandler],
  ['record-audio', recordAudio as unknown as ToolHandler],
  ['transcribe', transcribe as unknown as ToolHandler],
]);

let runner: HelperRunner | null = null;
afterEach(() => {
  setEngines(null);
  setAfconvert(null);
  runner?.stop();
  runner = null;
});

/**
 * A queue for the four tools on a Mac with no Media toolkit: FFmpeg is
 * offered but not installed, `getFfmpeg` finds none and counts each time
 * it is asked, and every tool needs the toolkit by its manifest, as in
 * the app.
 */
function bare(env: Record<string, string> = {}, mac: MacState = speechMac) {
  runner = new HelperRunner({
    program: () => ({ file: process.execPath, args: [fakeHelper] }),
    env,
  });
  const helper = runner;
  const engines = new Engines({
    tools: [
      { id: 'replace-audio', name: 'Replace Audio', area: 'media' },
      { id: 'burn-in-subtitles', name: 'Burn In Subtitles', area: 'media' },
      { id: 'record-audio', name: 'Record Audio', area: 'media' },
      { id: 'transcribe', name: 'Transcribe', area: 'speech' },
    ],
    mac: () => mac,
    run: (command, request, options) => helper.run(command, request, options),
    toolkit: () => ({ installed: null, offered: 30_000_000 }),
  });
  setEngines(engines);
  const out = freshDir('saved');
  const asked = { ffmpeg: 0 };
  const queue = new ToolQueue({
    handlers,
    getFfmpeg: () => {
      asked.ffmpeg += 1;
      return null;
    },
    requirements: new Map(
      [...handlers.keys()].map((id) => [id, ['media'] as const]),
    ),
    assertToolkits: (ids) => {
      if (ids.includes('media')) throw new ToolkitMissingError('media');
    },
    getOutputDir: () => out,
    engineOffers: (id) => engines.offersFor(id),
  });
  return { queue, out, asked };
}

/** The job's end, however it ends. */
function ended(queue: ToolQueue, id: string): Promise<ToolJob> {
  return new Promise((resolve) => {
    const look = () => {
      const job = queue.list().find((one) => one.id === id)!;
      if (['done', 'failed', 'cancelled'].includes(job.status)) {
        queue.off('job-updated', look);
        resolve(job);
      }
    };
    queue.on('job-updated', look);
    look();
  });
}

/** The commands the fake helper was asked, in order. */
const commands = (log: string) =>
  readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => line.slice(0, line.indexOf(' ')));

/** A file of that name holding a few bytes: the fake helper reads none of
 *  it, so no FFmpeg is needed to make one. */
function made(name: string, text = 'media') {
  const file = path.join(freshDir('in'), name);
  writeFileSync(file, text);
  return file;
}

/** The files in a folder, but the work folders the queue makes. */
const filesIn = (dir: string) =>
  readdirSync(dir).filter((name) => !name.startsWith('.offlane-work-'));

const helperLog = () => path.join(freshDir('log'), 'helper.log');

const toolkitWords = 'Install the Media toolkit to use this.';

describe('macOS’s engine with no Media toolkit', () => {
  test('Replace Audio measures and makes it with macOS alone', async () => {
    const log = helperLog();
    const { queue, out, asked } = bare({ FAKE_HELPER_LOG: log });
    const [job] = queue.run('replace-audio', {
      files: [made('clip.mp4')],
      links: [],
      values: { engine: MACOS, volume: 'Same' },
      attachments: { audio: made('song.m4a') },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(filesIn(out), ['clip-new-audio.mp4']);
    assert.deepEqual(commands(log), [
      'probe-media',
      'probe-media',
      'replace-audio',
    ]);
    assert.equal(asked.ffmpeg, 0);
  });

  test('Replace Audio says, in words, a file macOS finds no sound in', async () => {
    const { queue, out } = bare({
      FAKE_HELPER_MEDIA: JSON.stringify({
        seconds: 3,
        video: null,
        audio: false,
      }),
    });
    const [job] = queue.run('replace-audio', {
      files: [made('clip.mov')],
      links: [],
      values: { engine: MACOS },
      attachments: { audio: made('song.m4a') },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'failed');
    assert.equal(done.error, 'This file has no video to put audio in.');
    assert.deepEqual(readdirSync(out), []);
  });

  test('Burn In Subtitles from a file', async () => {
    const log = helperLog();
    const { queue, out, asked } = bare({ FAKE_HELPER_LOG: log });
    const [job] = queue.run('burn-in-subtitles', {
      files: [made('talk.mov')],
      links: [],
      values: { engine: MACOS, subtitles: 'From File', style: 'Outline' },
      attachments: { subtitleFile: made('talk.srt', srt()) },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(filesIn(out), ['talk-subtitled.mp4']);
    assert.deepEqual(commands(log), ['probe-media', 'burn-subtitles']);
    assert.equal(asked.ffmpeg, 0);
  });

  test('Burn In Subtitles heard from the video', async () => {
    const log = helperLog();
    const { queue, out, asked } = bare({ FAKE_HELPER_LOG: log });
    const [job] = queue.run('burn-in-subtitles', {
      files: [made('talk.mp4')],
      links: [],
      values: {
        engine: MACOS,
        subtitles: 'Transcribe',
        language: 'en-US',
        style: 'Outline',
      },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(filesIn(out), ['talk-subtitled.mp4']);
    assert.deepEqual(commands(log), [
      'speech-language',
      'probe-media',
      'extract-audio',
      'transcribe',
      'burn-subtitles',
    ]);
    assert.equal(asked.ffmpeg, 0);
  });

  test('Transcribe takes the sound out with macOS', async () => {
    const log = helperLog();
    const { queue, out, asked } = bare({ FAKE_HELPER_LOG: log });
    const [job] = queue.run('transcribe', {
      files: [made('memo.m4a')],
      links: [],
      values: { engine: MACOS, language: 'en-US', format: 'SRT' },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(filesIn(out), ['memo.srt']);
    assert.match(readFileSync(path.join(out, 'memo.srt'), 'utf8'), /Hello\./);
    assert.deepEqual(commands(log), [
      'speech-language',
      'probe-media',
      'extract-audio',
      'transcribe',
    ]);
    assert.equal(asked.ffmpeg, 0);
    // The sound it took out went with the run.
    const request = readFileSync(log, 'utf8')
      .split('\n')
      .find((line) => line.startsWith('extract-audio '))!;
    const { out: sound } = JSON.parse(request.slice(request.indexOf(' ') + 1));
    assert.equal(path.basename(sound), 'sound.wav');
    assert.equal(existsSync(sound), false);
  });

  test('Transcribe says a file with no sound, measured by macOS', async () => {
    const { queue } = bare({
      FAKE_HELPER_MEDIA: JSON.stringify({
        seconds: 3,
        video: null,
        audio: false,
      }),
    });
    const [job] = queue.run('transcribe', {
      files: [made('still.mov')],
      links: [],
      values: { engine: MACOS, language: 'en-US', format: 'SRT' },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'failed');
    assert.equal(done.error, 'This file has no sound to transcribe.');
  });

  test('Record Audio measures with macOS and converts with afconvert', async () => {
    const dir = freshDir('afconvert');
    const program = path.join(dir, 'afconvert');
    // Copies its input (the last but one argument) to its output.
    writeFileSync(
      program,
      [
        '#!/bin/sh',
        'n=$#; i=0',
        'for arg in "$@"; do i=$((i+1))',
        '  [ $i -eq $((n-1)) ] && from="$arg"',
        '  [ $i -eq $n ] && to="$arg"',
        'done',
        'cp "$from" "$to"',
        '',
      ].join('\n'),
    );
    chmodSync(program, 0o755);
    setAfconvert(program);
    const log = helperLog();
    const { queue, out, asked } = bare({ FAKE_HELPER_LOG: log });
    const [job] = queue.run('record-audio', {
      files: [made('Recording 2026-12-02 at 09.00.00.wav')],
      links: [],
      values: { engine: MACOS, format: 'M4A', quality: 'High' },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(filesIn(out), ['Recording 2026-12-02 at 09.00.00.m4a']);
    assert.deepEqual(commands(log), ['probe-media']);
    assert.equal(asked.ffmpeg, 0);
  });

  test('a take macOS finds no sound in is said, and nothing is made', async () => {
    setAfconvert('/nonexistent/afconvert');
    const { queue, out } = bare({
      FAKE_HELPER_MEDIA: JSON.stringify({
        seconds: 0,
        video: null,
        audio: false,
      }),
    });
    const [job] = queue.run('record-audio', {
      files: [made('Recording.wav')],
      links: [],
      values: { engine: MACOS, format: 'WAV' },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'failed');
    assert.equal(done.error, 'The recording has no sound in it.');
    assert.deepEqual(readdirSync(out), []);
  });

  test('a file macOS can’t read is said in words', async () => {
    const { queue } = bare({
      FAKE_HELPER: 'error',
      FAKE_HELPER_ERROR: 'unreadable',
    });
    const [job] = queue.run('replace-audio', {
      files: [made('clip.mp4')],
      links: [],
      values: { engine: MACOS },
      attachments: { audio: made('song.m4a') },
    });
    const done = await ended(queue, job.id);
    assert.equal(done.status, 'failed');
    assert.equal(done.error, 'macOS can’t read clip.mp4.');
  });
});

describe('where FFmpeg is needed and its toolkit isn’t there', () => {
  test('Transcribe of a file only FFmpeg takes the sound out of', () => {
    const { queue } = bare();
    assert.throws(
      () =>
        queue.run('transcribe', {
          files: [made('talk.mkv')],
          links: [],
          values: { engine: MACOS, language: 'en-US', format: 'SRT' },
        }),
      (error) =>
        error instanceof ToolkitMissingError && error.message === toolkitWords,
    );
    assert.deepEqual(queue.list(), []);
  });

  test('a file only FFmpeg reads, its engine chosen', () => {
    const { queue } = bare();
    for (const engine of ['ffmpeg', MACOS, '']) {
      assert.throws(
        () =>
          queue.run('replace-audio', {
            files: [made('clip.mkv')],
            links: [],
            values: { engine },
            attachments: { audio: made('song.m4a') },
          }),
        { message: toolkitWords },
        engine,
      );
    }
  });

  test('Transcribe where macOS can’t hear speech says why, not the toolkit', () => {
    const old = oldMac;
    const { queue } = bare({}, old);
    assert.throws(
      () =>
        queue.run('transcribe', {
          files: [made('talk.mkv')],
          links: [],
          values: { engine: MACOS, language: 'en-US', format: 'SRT' },
        }),
      /needs macOS 26 or later/,
    );
  });

  test('FFmpeg’s engine where macOS’s can’t run', () => {
    const { queue } = bare({}, { status: 'unknown' });
    for (const tool of ['replace-audio', 'burn-in-subtitles', 'record-audio']) {
      assert.throws(
        () =>
          queue.run(tool, {
            files: [made(tool === 'record-audio' ? 'take.wav' : 'clip.mp4')],
            links: [],
            values: { engine: 'ffmpeg' },
          }),
        { message: toolkitWords },
        tool,
      );
    }
  });

  test('a preview, which is FFmpeg’s on either engine', async () => {
    const { queue } = bare();
    await assert.rejects(
      queue.preview(
        'burn-in-subtitles',
        {
          file: made('talk.mp4'),
          values: { engine: MACOS, subtitles: 'From File' },
          attachments: { subtitleFile: made('talk.srt', srt()) },
        },
        { dir: freshDir('preview'), signal: new AbortController().signal },
      ),
      { message: toolkitWords },
    );
  });
});
