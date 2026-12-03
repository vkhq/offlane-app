// Transcribe: a transcript's timed lines made into subtitles that can be
// read (and SRT, VTT or plain text), the words it says when it can't, the
// card that offers a speech language's download, and the tool run end to
// end on the fake helper, with FFmpeg where it is here.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import type { ResolvedFfmpeg } from '../../main/engine/binaries';
import { Engines, setEngines } from '../../main/engines';
import { HelperRunner, type HelperRun } from '../../main/helper/run';
import { SpeechLanguages } from '../../main/helper/speechLanguages';
import { type ToolHandler, ToolQueue } from '../../main/tools/queue';
import type { EngineOffer } from 'offlane-core/shared/engines';
import type { Capabilities } from 'offlane-core/shared/helper/protocol';
import {
  type MacState,
  type MacView,
  macChoices,
  macView,
} from 'offlane-core/shared/helper/reasons';
import {
  CUE_LINE_CHARS,
  CUE_MAX_SECONDS,
  LIVE_CHARS,
  type Segment,
  type SubtitleCue,
  cuesFromSegments,
  liveText,
  paragraphsOf,
  tidySegments,
  writePlainText,
  writeSrt,
  writeTranscript,
  writeVtt,
} from 'offlane-core/shared/text/subtitles';
import { parseCues } from 'offlane-core/shared/textResult';
import type { ToolJob } from 'offlane-core/shared/tools';
import { speechLanguageHold } from '../../shared/helper/speechDownload';
import handler from '../../tools/text/transcribe/handler';
import { options } from 'offlane-core/tools/text/transcribe/options';
import {
  NO_SOUND,
  languageProblem,
  transcribeProblem,
} from '../../tools/text/transcribe/problems';
import {
  clip,
  ffmpeg,
  ffprobe,
  noFfmpeg,
  probe,
  tone,
} from '../fixtures/media';
import { cues as fixtureCues, freshDir, srt, vtt } from '../fixtures/texts';

/** Words of `n` characters each, as a segment's text. */
const words = (count: number, n = 4) =>
  Array.from({ length: count }, (_, i) =>
    String.fromCharCode(97 + (i % 26)).repeat(n),
  ).join(' ');

const allLines = (cues: SubtitleCue[]) => cues.flatMap((cue) => cue.lines);

describe('subtitles from a transcript', () => {
  test('a short line is one cue, as it was heard', () => {
    const cues = cuesFromSegments([
      { start: 1, end: 2.5, text: ' Hello  there. ' },
    ]);
    assert.deepEqual(cues, [{ start: 1, end: 2.5, lines: ['Hello there.'] }]);
  });

  test('a pause of 0.3 seconds or more starts a new cue; a shorter one doesn’t', () => {
    const cues = cuesFromSegments([
      { start: 0, end: 1, text: 'One.' },
      { start: 1.2, end: 2, text: 'Two.' },
      { start: 2.3, end: 3.5, text: 'Three.' },
    ]);
    assert.deepEqual(
      cues.map((cue) => cue.lines.join(' ')),
      ['One. Two.', 'Three.'],
    );
  });

  test('no line is longer than 42 characters, and no cue more than two lines', () => {
    const cues = cuesFromSegments([
      { start: 0, end: 30, text: words(60) },
      { start: 30, end: 31, text: 'antidisestablishmentarianism' },
    ]);
    assert.ok(cues.length > 1);
    for (const cue of cues) {
      assert.ok(cue.lines.length >= 1 && cue.lines.length <= 2);
      for (const line of cue.lines) {
        assert.ok(line.length <= CUE_LINE_CHARS, `${line.length}: ${line}`);
      }
    }
    // Every word is there once, in order.
    assert.equal(
      allLines(cues).join(' '),
      `${words(60)} antidisestablishmentarianism`,
    );
  });

  test('two lines are broken where they are closest in length', () => {
    const [cue] = cuesFromSegments([
      {
        start: 0,
        end: 3,
        text: 'The quick brown fox jumps over the lazy dog and runs off',
      },
    ]);
    assert.equal(cue.lines.length, 2);
    const [top, bottom] = cue.lines.map((line) => line.length);
    assert.ok(Math.abs(top - bottom) <= 6, `${top} and ${bottom}`);
  });

  test('a cue shows for one to seven seconds', () => {
    const slow = cuesFromSegments([{ start: 0, end: 20, text: words(12) }]);
    for (const cue of slow) {
      assert.ok(cue.end - cue.start <= CUE_MAX_SECONDS + 1e-9);
    }
    assert.ok(slow.length >= 3, 'twenty seconds of words need three cues');
    // A word said in a moment still shows for a second…
    const quick = cuesFromSegments([
      { start: 5, end: 5.2, text: 'Hi.' },
      { start: 10, end: 11, text: 'Later.' },
    ]);
    assert.deepEqual(quick[0], { start: 5, end: 6, lines: ['Hi.'] });
    // …but never over the next.
    const close = cuesFromSegments([
      { start: 5, end: 5.2, text: 'Hi.' },
      { start: 5.6, end: 6.5, text: 'There.' },
    ]);
    assert.equal(close[0].end, 5.6);
    // A single word held long is cut at seven seconds.
    const held = cuesFromSegments([{ start: 0, end: 12, text: 'Ohhh' }]);
    assert.deepEqual(held, [
      { start: 0, end: CUE_MAX_SECONDS, lines: ['Ohhh'] },
    ]);
  });

  test('cues never overlap and come in order, whatever order the lines came in', () => {
    const cues = cuesFromSegments([
      { start: 9, end: 10, text: 'Last.' },
      { start: 0, end: 4, text: words(20) },
      { start: 4.1, end: 8, text: words(15) },
    ]);
    for (let i = 1; i < cues.length; i++) {
      assert.ok(cues[i].start >= cues[i - 1].end - 1e-9, `cue ${i}`);
    }
    assert.deepEqual(cues.at(-1)!.lines, ['Last.']);
  });

  test('Chinese and Japanese break between characters, with no spaces added', () => {
    const chinese = '你好世界'.repeat(30);
    const cues = cuesFromSegments([{ start: 0, end: 6, text: chinese }]);
    for (const line of allLines(cues)) {
      assert.ok(line.length <= CUE_LINE_CHARS);
      assert.ok(!line.includes(' '));
    }
    assert.equal(allLines(cues).join(''), chinese);
    // Two segments of it join without a space; Latin after it has none
    // either, as it was written so.
    const [joined] = cuesFromSegments([
      { start: 0, end: 1, text: 'こんにちは。' },
      { start: 1.1, end: 2, text: '元気ですか' },
    ]);
    assert.deepEqual(joined.lines, ['こんにちは。元気ですか']);
    const [mixed] = cuesFromSegments([
      { start: 0, end: 2, text: '我用Offlane工作 every day' },
    ]);
    assert.deepEqual(mixed.lines, ['我用Offlane工作 every day']);
  });

  test('right-to-left words and accents keep their order and letters', () => {
    const text = 'مرحبا بالعالم 2024 Café crème';
    const [cue] = cuesFromSegments([{ start: 0, end: 2, text }]);
    assert.deepEqual(cue.lines, [text]);
  });

  test('empty, blank and backwards lines are tidied, never kept as they came', () => {
    assert.deepEqual(cuesFromSegments([]), []);
    assert.deepEqual(
      tidySegments([
        { start: 2, end: 1, text: 'Backwards' },
        { start: 0, end: 1, text: '   ' },
        { start: -1, end: Number.NaN, text: 'Odd' },
      ]),
      [
        { start: 0, end: 0, text: 'Odd' },
        { start: 2, end: 2, text: 'Backwards' },
      ],
    );
  });
});

describe('SRT and VTT, as the test subtitles are written', () => {
  // The test files' cues, as a transcript would give them.
  const given: SubtitleCue[] = fixtureCues.map((cue) => ({
    start: cue.start,
    end: cue.end,
    lines: cue.text.split('\n'),
  }));

  test('SRT is written exactly as the test files write it', () => {
    assert.equal(writeSrt(given), srt());
  });

  test('VTT is written exactly as the test files write it, markup escaped', () => {
    assert.equal(writeVtt(given), vtt());
    const tricky = [{ start: 0, end: 1, lines: ['<b>Tom & Jerry</b>'] }];
    assert.equal(
      writeVtt(tricky),
      'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n&lt;b&gt;Tom &amp; Jerry&lt;/b&gt;\n',
    );
    assert.deepEqual(parseCues(writeVtt(tricky))[0].text, '<b>Tom & Jerry</b>');
  });

  test('what is written reads back as it was, through the card’s parser', () => {
    for (const written of [writeSrt(given), writeVtt(given)]) {
      const read = parseCues(written);
      assert.deepEqual(
        read.map((cue) => [cue.start, cue.end, cue.text]),
        fixtureCues.map((cue) => [cue.start, cue.end, cue.text]),
      );
    }
  });

  test('words that look like a time line can’t break a cue', () => {
    const odd = [{ start: 0, end: 1, lines: ['a --> b'] }];
    assert.equal(parseCues(writeSrt(odd))[0].text, 'a → b');
    assert.equal(parseCues(writeVtt(odd))[0].text, 'a → b');
  });

  test('times past an hour, and rounding into the next second', () => {
    const late = [{ start: 3723.9996, end: 3725.5, lines: ['Late'] }];
    assert.match(writeSrt(late), /^1\n01:02:04,000 --> 01:02:05,500\n/);
  });
});

describe('plain text', () => {
  const segments: Segment[] = [
    { start: 0, end: 2, text: 'We began early.' },
    { start: 2.2, end: 4, text: 'It rained.' },
    { start: 70, end: 72, text: 'Later, the sun came out.' },
  ];

  test('paragraphs break at a long silence', () => {
    assert.deepEqual(paragraphsOf(segments), [
      { start: 0, text: 'We began early. It rained.' },
      { start: 70, text: 'Later, the sun came out.' },
    ]);
  });

  test('with Timestamps, each paragraph starts with its time', () => {
    assert.equal(
      writePlainText(segments, true),
      '[0:00] We began early. It rained.\n\n[1:10] Later, the sun came out.\n',
    );
    assert.equal(
      writePlainText(segments, false),
      'We began early. It rained.\n\nLater, the sun came out.\n',
    );
  });

  test('a long paragraph ends at a sentence, a very long one at a line', () => {
    const sentence = `${'word '.repeat(30).trim()}.`;
    const many = Array.from({ length: 40 }, (_, i) => ({
      start: i,
      end: i + 0.9,
      text: sentence,
    }));
    const paragraphs = paragraphsOf(many);
    assert.ok(paragraphs.length > 1);
    for (const paragraph of paragraphs) {
      assert.ok(paragraph.text.length < 1200 + sentence.length);
    }
    const endless = Array.from({ length: 40 }, (_, i) => ({
      start: i,
      end: i + 0.9,
      text: 'word '.repeat(30).trim(),
    }));
    assert.ok(paragraphsOf(endless).length > 1);
  });

  test('each format names its own extension; nothing heard is nothing', () => {
    assert.equal(writeTranscript(segments, 'SRT', false).ext, 'srt');
    assert.equal(writeTranscript(segments, 'VTT', false).ext, 'vtt');
    assert.equal(writeTranscript(segments, 'Plain Text', true).ext, 'txt');
    assert.equal(writeTranscript([], 'Plain Text', true).text, '');
    assert.equal(writeTranscript([], 'SRT', false).text, '');
  });
});

describe('the words heard so far, on the card', () => {
  test('a line each, only the newest whole lines when there are many', () => {
    assert.equal(
      liveText([
        { start: 0, end: 1, text: 'One' },
        { start: 1, end: 2, text: ' Two ' },
      ]),
      'One\nTwo',
    );
    const many = Array.from({ length: 200 }, (_, i) => ({
      start: i,
      end: i + 1,
      text: `Line number ${i} of many.`,
    }));
    const shown = liveText(many);
    assert.ok(shown.length <= LIVE_CHARS);
    assert.ok(shown.endsWith('Line number 199 of many.'));
    assert.ok(shown.split('\n')[0].startsWith('Line number '));
  });
});

describe('what Transcribe says', () => {
  test('a language to download, one this Mac can’t do, and one that is here', () => {
    assert.equal(
      languageProblem('fr-FR', 'downloadable'),
      'French (France) speech isn’t on this Mac yet. Download it from Apple (about 200 MB). Nothing of yours is sent.',
    );
    assert.match(languageProblem('xx', 'unsupported')!, /can’t be transcribed/);
    assert.equal(languageProblem('en-US', 'installed'), null);
  });

  test('every reason of the engine’s is a sentence of the person’s', () => {
    for (const code of [
      'unsupported-os',
      'not-enabled',
      'not-eligible',
      'model-not-ready',
      'language-missing',
      'language-unsupported',
      'unreadable',
      'refused-by-model',
      'too-long',
      'cancelled',
      'failed',
    ] as const) {
      const words = transcribeProblem(code, 'de-DE');
      assert.match(words, /^[A-Zm].*[.]$/, code);
      assert.ok(!/helper|error|code/i.test(words), code);
    }
  });
});

describe('the card for a speech language not on this Mac', () => {
  const capabilities: Capabilities = {
    macos: '26.1',
    text: { available: true, languages: [] },
    subject: { available: true },
    speech: {
      available: true,
      languages: ['en-US', 'fr-FR'],
      installed: ['en-US'],
    },
    translation: { available: false, languages: [] },
    model: { availability: 'available', contextSize: 4096 },
  };
  const view: MacView = macView({ status: 'known', capabilities }, []);
  const macos = { kind: 'macos', ready: true } as const;

  test('macOS’s engine, a language still to download: its words and Download', () => {
    const reason = speechLanguageHold({
      engine: macos,
      language: 'fr-FR',
      view,
      download: undefined,
    });
    assert.equal(reason?.action, 'download-language');
    assert.match(reason!.words, /Nothing of yours is sent/);
  });

  test('nothing held for a language that is here, another engine, or before it is known', () => {
    const hold = (over: Partial<Parameters<typeof speechLanguageHold>[0]>) =>
      speechLanguageHold({
        engine: macos,
        language: 'fr-FR',
        view,
        download: undefined,
        ...over,
      });
    assert.equal(hold({ language: 'en-US' }), null);
    assert.equal(hold({ engine: { kind: 'download', ready: true } }), null);
    assert.equal(hold({ engine: null }), null);
    assert.equal(hold({ view: null }), null);
    assert.equal(hold({ view: { ...view, status: 'checking' } }), null);
    assert.equal(hold({ language: '' }), null);
  });

  test('while it downloads, no button; if it fails, why, and Download again', () => {
    const downloading = speechLanguageHold({
      engine: macos,
      language: 'fr-FR',
      view,
      download: { state: 'downloading' },
    });
    assert.equal(downloading?.action, null);
    assert.match(downloading!.words, /^Downloading French \(France\) speech/);
    const failed = speechLanguageHold({
      engine: macos,
      language: 'fr-FR',
      view,
      download: { state: 'failed', words: 'It couldn’t.' },
    });
    assert.equal(failed?.words, 'It couldn’t.');
    assert.equal(failed?.action, 'download-language');
  });

  test('just downloaded holds nothing back; long after, the Mac’s list counts again', () => {
    const done = { state: 'done', at: 1_000 } as const;
    const at = (now: number) =>
      speechLanguageHold({
        engine: macos,
        language: 'fr-FR',
        view,
        download: done,
        now,
      });
    assert.equal(at(2_000), null);
    assert.equal(at(1_000 + 61_000)?.action, 'download-language');
  });
});

describe('downloading a speech language, in main', () => {
  const make = (
    install: (
      language: string,
    ) => Promise<'installed' | 'downloadable' | 'unsupported'>,
  ) => {
    const asked: string[] = [];
    let ended = 0;
    const languages = new SpeechLanguages({
      languages: () => ['en-US', 'fr-FR'],
      install: (language) => {
        asked.push(language);
        return install(language);
      },
      ended: () => {
        ended += 1;
      },
    });
    return { languages, asked, ended: () => ended };
  };

  test('only a language this Mac lists is fetched', async () => {
    const { languages, asked } = make(async () => 'installed');
    for (const forged of [
      'xx-XX',
      '../../etc',
      42,
      null,
      'fr-FR; rm',
      'FR-fr',
    ]) {
      await assert.rejects(languages.install(forged), /can’t be transcribed/);
    }
    assert.deepEqual(asked, []);
    assert.equal(await languages.install('fr-FR'), 'installed');
    assert.deepEqual(asked, ['fr-FR']);
  });

  test('pressed twice, it is fetched once; once over, the Mac is asked again', async () => {
    let finish!: () => void;
    const { languages, asked, ended } = make(
      () => new Promise((resolve) => (finish = () => resolve('installed'))),
    );
    const first = languages.install('fr-FR');
    const second = languages.install('fr-FR');
    assert.equal(first, second);
    // Another language waits until this one is done.
    await assert.rejects(languages.install('en-US'), /Another language/);
    finish();
    await first;
    assert.deepEqual(asked, ['fr-FR']);
    assert.equal(ended(), 1);
  });

  test('a download that fails, or doesn’t install, is said in words', async () => {
    const failing = make(() => Promise.reject(new Error('helper code 7')));
    await assert.rejects(
      failing.languages.install('fr-FR'),
      (error: Error) =>
        error.message.startsWith(
          'French (France) speech couldn’t be downloaded from Apple',
        ) && !error.message.includes('helper'),
    );
    assert.equal(failing.ended(), 1);
    const not = make(async () => 'downloadable');
    await assert.rejects(
      not.languages.install('fr-FR'),
      /couldn’t be downloaded/,
    );
  });
});

describe('a run’s words so far', () => {
  test('shown while it runs, gone once it ends, and never kept', async () => {
    const dir = freshDir('partial');
    const file = path.join(dir, 'jobs.json');
    const input = path.join(dir, 'in.txt');
    writeFileSync(input, 'x');
    let release!: () => void;
    const seen: (string | undefined)[] = [];
    const tool: ToolHandler = {
      options: {},
      async run(context) {
        context.partial?.('Hello');
        await new Promise<void>((resolve) => (release = resolve));
      },
    };
    const queue = new ToolQueue({
      handlers: new Map([['tool', tool]]),
      getFfmpeg: () => null,
      getOutputDir: () => dir,
      file,
    });
    queue.on('job-updated', (job) => seen.push(job.partial));
    const [job] = queue.run('tool', { files: [input], links: [], values: {} });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(seen.includes('Hello'));
    release();
    const ended = await new Promise<ToolJob>((resolve) => {
      const check = (now: ToolJob) => {
        if (now.id === job.id && now.status === 'done') resolve(now);
      };
      queue.on('job-updated', check);
    });
    assert.equal(ended.partial, undefined);
    assert.ok(!readFileSync(file, 'utf8').includes('Hello'));
  });
});

/**
 * `file` under a Matroska name, which macOS doesn't open: FFmpeg, which
 * goes by what is in a file, then measures it and takes out its sound, as
 * it does for any file macOS can't. Named as it was, but for that.
 */
function forFfmpeg(file: string): string {
  const named = path.join(
    freshDir('for-ffmpeg'),
    `${path.basename(file, path.extname(file))}.mkv`,
  );
  copyFileSync(file, named);
  return named;
}

// The tool itself, on the fake helper, which hears three lines in English
// and has French to download. Its files are ones only FFmpeg reads, so its
// work is seen through FFmpeg's; macOS's own taking out of the sound is in
// media/noToolkit.test.ts.
describe('Transcribe, run', { skip: noFfmpeg ?? false }, () => {
  const fake = path.resolve(__dirname, '../fakes/helper.mjs');
  const log = path.join(freshDir('helper-log'), 'requests.log');
  const runner = new HelperRunner({
    program: () => ({ file: process.execPath, args: [fake] }),
    env: { FAKE_HELPER_LOG: log },
  });
  after(() => {
    setEngines(null);
    runner.stop();
  });
  const fakeCaps: Capabilities = {
    macos: '27.0.1',
    text: { available: true, languages: [] },
    subject: { available: true },
    speech: {
      available: true,
      languages: ['en-US', 'en-GB', 'fr-FR', 'de-DE'],
      installed: ['en-US', 'en-GB'],
    },
    translation: { available: false, languages: [] },
    model: { availability: 'available', contextSize: 4096 },
  };
  const state: MacState = { status: 'known', capabilities: fakeCaps };
  // What the engine was given to listen to, looked at as it was given.
  const heard: ReturnType<typeof probe>[] = [];
  const run: HelperRun = (command, request, opts) => {
    if (command === 'transcribe') {
      heard.push(probe((request as { audio: string }).audio));
    }
    return runner.run(command, request, opts);
  };
  const engines = new Engines({
    tools: [{ id: 'transcribe', name: 'Transcribe', area: 'speech' }],
    mac: () => state,
    run,
  });
  setEngines(engines);

  async function transcribe(input: string, values: Record<string, unknown>) {
    const out = freshDir('transcripts');
    const queue = new ToolQueue({
      handlers: new Map([['transcribe', handler as unknown as ToolHandler]]),
      getFfmpeg: (): ResolvedFfmpeg => ({
        dir: path.dirname(ffmpeg!),
        ffmpeg: ffmpeg!,
        ffprobe: ffprobe!,
        variant: 'lgpl',
        version: null,
      }),
      getOutputDir: () => out,
      macChoices: () => macChoices(state),
      engineOffers: (id) => engines.offersFor(id),
    });
    const partials: string[] = [];
    queue.on('job-updated', (one) => one.partial && partials.push(one.partial));
    const [job] = queue.run('transcribe', {
      files: [forFfmpeg(input)],
      links: [],
      values: { engine: 'macos', language: 'en-US', ...values },
    });
    const ended = await new Promise<ToolJob>((resolve) => {
      const check = () => {
        const now = queue.list().find((one) => one.id === job.id)!;
        if (now.status !== 'queued' && now.status !== 'running') {
          queue.off('job-updated', check);
          resolve(now);
        }
      };
      queue.on('job-updated', check);
      check();
    });
    return { job: ended, outputs: queue.outputsOf(job.id), out, partials };
  }

  const requests = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean)
      : [];

  test('a sound becomes SRT: 16 kHz mono for the engine, its lines as cues', async () => {
    heard.length = 0;
    const { job, outputs, out, partials } = await transcribe(tone(6), {
      format: 'SRT',
    });
    assert.equal(job.status, 'done', job.error ?? '');
    assert.equal(outputs.length, 1);
    assert.equal(path.basename(outputs[0]), 'tone.srt');
    const cues = parseCues(readFileSync(outputs[0], 'utf8'));
    assert.deepEqual(
      cues.map((cue) => [cue.start, cue.end, cue.text]),
      [
        [0, 1.5, 'Hello.'],
        [2, 3.5, 'This is a test.'],
        [4, 5.5, 'Goodbye.'],
      ],
    );
    assert.deepEqual(heard[0].audio, {
      codec: 'pcm_s16le',
      channels: 1,
      sampleRate: 16000,
    });
    assert.equal(heard[0].video, null);
    // Nothing of the work is left beside the transcript.
    assert.deepEqual(readdirSync(out), ['tone.srt']);
    // The card was told the lines as they came.
    assert.ok(partials.some((text) => text.startsWith('Hello.')));
    assert.equal(job.partial, undefined);
  });

  test('a video’s sound, as plain text with times, or as VTT', async () => {
    const video = clip({ seconds: 2 });
    const plain = await transcribe(video, {
      format: 'Plain Text',
      timestamps: true,
    });
    assert.equal(plain.job.status, 'done', plain.job.error ?? '');
    assert.equal(
      readFileSync(plain.outputs[0], 'utf8'),
      '[0:00] Hello. This is a test. Goodbye.\n',
    );
    const vttRun = await transcribe(video, { format: 'VTT' });
    assert.match(
      readFileSync(vttRun.outputs[0], 'utf8'),
      /^WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello\.\n/,
    );
  });

  test('a video with no sound is refused, and nothing is made', async () => {
    const { job, outputs, out } = await transcribe(clip({ audio: false }), {
      format: 'SRT',
    });
    assert.equal(job.status, 'failed');
    assert.equal(job.error, NO_SOUND);
    assert.deepEqual(outputs, []);
    assert.deepEqual(readdirSync(out), []);
  });

  test('sound longer than is heard in one go is refused before any work', async () => {
    // Eight hours and two minutes of silence: one minute of MP3 with no
    // header of its length, over and over, which FFmpeg reads as long as
    // its bytes say.
    const dir = freshDir('long-sound');
    const minute = path.join(dir, 'minute.mp3');
    const made = spawnSync(ffmpeg!, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=8000:cl=mono',
      '-t',
      '60',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '8k',
      '-write_xing',
      '0',
      '-id3v2_version',
      '0',
      minute,
    ]);
    assert.equal(made.status, 0, String(made.stderr));
    const lecture = path.join(dir, 'Lecture.mp3');
    writeFileSync(
      lecture,
      Buffer.concat(Array.from({ length: 482 }, () => readFileSync(minute))),
    );
    const before = requests().length;
    heard.length = 0;
    const { job, outputs, out } = await transcribe(lecture, { format: 'SRT' });
    assert.equal(job.status, 'failed');
    // An encoder's minute runs a little over: its length as FFmpeg reads it.
    assert.match(
      job.error ?? '',
      /^This file’s sound is 8 hours [23] minutes long\./,
    );
    assert.match(job.error ?? '', /Up to 8 hours is transcribed at a time/);
    // Only the language was asked about: nothing was heard or made.
    assert.equal(heard.length, 0);
    assert.ok(
      requests()
        .slice(before)
        .every((one) => one.startsWith('speech-language ')),
    );
    assert.deepEqual(outputs, []);
    assert.deepEqual(readdirSync(out), []);
  });

  test('a language still to download stops it before any work', async () => {
    const before = requests().length;
    heard.length = 0;
    const { job, out } = await transcribe(tone(2), {
      language: 'fr-FR',
      format: 'SRT',
    });
    assert.equal(job.status, 'failed');
    assert.equal(job.error, languageProblem('fr-FR', 'downloadable'));
    // The engine was asked about the language, and nothing more.
    const asked = requests().slice(before);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /^speech-language /);
    assert.equal(heard.length, 0);
    assert.deepEqual(readdirSync(out), []);
  });

  test('a language this Mac doesn’t list, or a forged engine, is refused at the start', async () => {
    await assert.rejects(
      transcribe(tone(2), { language: 'xx-XX', format: 'SRT' }),
      /can’t work in that language/,
    );
    await assert.rejects(
      transcribe(tone(2), { engine: '/usr/bin/whisper', format: 'SRT' }),
      /engine can’t be used here/,
    );
  });

  test('the engine’s own reasons are said in the person’s words', async () => {
    const failing = new HelperRunner({
      program: () => ({ file: process.execPath, args: [fake] }),
      env: { FAKE_HELPER: 'crash' },
    });
    const failingEngines = new Engines({
      tools: [{ id: 'transcribe', name: 'Transcribe', area: 'speech' }],
      mac: () => state,
      run: failing.run,
    });
    setEngines(failingEngines);
    try {
      const { job } = await transcribe(tone(2), { format: 'SRT' });
      assert.equal(job.status, 'failed');
      assert.equal(job.error, transcribeProblem('failed', 'en-US'));
    } finally {
      setEngines(engines);
      failing.stop();
    }
  });

  test('cancelled while it listens: nothing is left, not even the sound made for it', async () => {
    const slow = new HelperRunner({
      program: () => ({ file: process.execPath, args: [fake] }),
      env: { FAKE_HELPER: 'slow', FAKE_HELPER_STEP_MS: '200' },
    });
    setEngines(
      new Engines({
        tools: [{ id: 'transcribe', name: 'Transcribe', area: 'speech' }],
        mac: () => state,
        run: slow.run,
      }),
    );
    const out = freshDir('cancelled');
    try {
      const queue = new ToolQueue({
        handlers: new Map([['transcribe', handler as unknown as ToolHandler]]),
        getFfmpeg: (): ResolvedFfmpeg => ({
          dir: path.dirname(ffmpeg!),
          ffmpeg: ffmpeg!,
          ffprobe: ffprobe!,
          variant: 'lgpl',
          version: null,
        }),
        getOutputDir: () => out,
        macChoices: () => macChoices(state),
        engineOffers: (id) => engines.offersFor(id),
      });
      const [job] = queue.run('transcribe', {
        files: [forFfmpeg(tone(2))],
        links: [],
        values: { engine: 'macos', language: 'en-US', format: 'SRT' },
      });
      // Once the engine is listening (past the sound's 10 %), Cancel.
      const ended = await new Promise<ToolJob>((resolve) => {
        queue.on('job-updated', (now) => {
          if (now.id !== job.id) return;
          if (now.status === 'running' && (now.progress ?? 0) > 10) {
            queue.cancel(job.id);
          }
          if (now.status !== 'queued' && now.status !== 'running') {
            resolve(now);
          }
        });
      });
      assert.equal(ended.status, 'cancelled');
      assert.deepEqual(queue.outputsOf(job.id), []);
      assert.deepEqual(readdirSync(out), []);
    } finally {
      setEngines(engines);
      slow.stop();
    }
  });

  test('the transcript’s page options: Timestamps only for plain text', () => {
    assert.deepEqual((options.timestamps as { when?: unknown }).when, {
      option: 'format',
      is: ['Plain Text'],
    });
    const offers: EngineOffer[] = engines.offersFor('transcribe');
    assert.equal(offers[0].id, 'macos');
    assert.equal(offers[0].ready, true);
  });
});

test('a full subtitle breaks after a sentence, not in the middle of one', () => {
  // As macOS heard a 6.5-second clip: three stretches of speech, with no
  // pause long enough to break on.
  const cues = cuesFromSegments([
    { start: 0.06, end: 1.08, text: 'Good afternoon.' },
    {
      start: 1.2,
      end: 4.5,
      text: 'This is a short test of transcription in a lane.',
    },
    { start: 4.5, end: 6.54, text: 'Everything happens on this Mac.' },
  ]);
  assert.deepEqual(
    cues.map(({ lines }) => lines.join(' / ')),
    [
      'Good afternoon. This is a short / test of transcription in a lane.',
      'Everything happens on this Mac.',
    ],
  );
  assert.ok(cues[0].end <= cues[1].start);
});

test('a sentence too long for one subtitle still breaks where it must', () => {
  const words = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ');
  const cues = cuesFromSegments([{ start: 0, end: 6, text: `${words}.` }]);
  assert.ok(cues.length >= 2);
  for (const { lines } of cues) {
    assert.ok(lines.length <= 2);
    for (const line of lines) assert.ok([...line].length <= 42, line);
  }
});
