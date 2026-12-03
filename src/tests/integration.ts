// Integration tests for the download engine and the toolkit installer, run
// with plain Node (no Electron): `npm run test:integration`.
//
// The engine tests use the real yt-dlp and ffmpeg from vendor/ (run
// `npm run fetch-binaries` first) against a local HTTP server, through
// yt-dlp's generic extractor, so they need no internet. The installer tests
// serve small fake archives whose "ffmpeg" is a shell script, so they run on
// macOS and Linux only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import {
  isQualityPreset,
  type Job,
  type Settings,
} from 'offlane-core/shared/types';
import { DownloadManager } from '../main/downloads/manager';
import { buildDownloadArgs, validateUrl } from '../main/engine/args';
import { isDemo, setDemo } from '../main/engine/demo';
import { resolveBinaries, resolveFfmpeg } from '../main/engine/binaries';
import {
  ExternalToolError,
  ExternalTools,
  searchDirs,
} from '../main/engine/external';
import { ytdlpAgeDays } from 'offlane-core/shared/externalTools';
import { classifyError, reason } from '../main/engine/errors';
import { toProbeResult } from '../main/engine/probe';
import { Player } from '../main/player';
import { cleanDownloadRequest } from '../main/downloads/requests';
import { parseLine, ProgressTracker } from '../main/engine/progress';
import type { ToolkitRelease } from '../main/toolkits/catalog';
import { FEED, parseFeed, verifyFeed } from '../main/toolkits/feed';
import {
  brand,
  brandServers,
  displayName,
  officialBuild,
} from 'offlane-core/shared/brand';
import { feedPublicKeys } from '../main/toolkits/trust';
import { ToolkitInstaller } from '../main/toolkits/installer';
import { Toolkits } from '../main/toolkits/service';
import {
  ToolkitMissingError,
  ToolkitStore,
  migrateLegacyFfmpeg,
  vendorToolkits,
} from '../main/toolkits/store';
import { StorageInventory } from '../main/storage/inventory';
import { SessionStore } from '../main/storage/sessions';
import { defaultSettings, mergeSettings } from '../main/storage/settings';
import { type ToolHandler, ToolQueue } from '../main/tools/queue';
import { QuickRuns } from '../main/launcher/service/features/quickrun';
import { loadTools as loadToolFiles } from './unit/toolLaunches';
import {
  clock,
  defineOptions,
  editorList,
  editorValue,
  file,
  inBar,
  isShown,
  parseClock,
  parseValues,
  quality,
  select,
  shownWhen,
  toggle,
} from 'offlane-core/shared/tools';
import { options as convertAudioOptions } from 'offlane-core/tools/audio/convert-audio/options';
import compressVideo from '../tools/video/compress-video/handler';
import muteVideo from '../tools/video/mute-video/handler';
import trimVideo from '../tools/video/trim-video/handler';
import resizeVideo from '../tools/video/resize-video/handler';
import rotateVideo from '../tools/video/rotate-video/handler';
import changeAspectRatio from '../tools/video/change-aspect-ratio/handler';
import cropVideo from '../tools/video/crop-video/handler';
import changeSpeed from '../tools/video/change-speed/handler';
import videoToGif from '../tools/video/video-to-gif/handler';
import burnInSubtitles from '../tools/video/burn-in-subtitles/handler';
import { ASS_LOOK_KEPT, ASS_TAMED } from 'offlane-core/shared/media/subtitles';
import {
  ass as fixtureAss,
  cueCases,
  srt as fixtureSrt,
  vtt as fixtureVtt,
} from './fixtures/texts';
import cleanUpAudio from '../tools/audio/clean-up-audio/handler';
import extractAudio from '../tools/audio/extract-audio/handler';
import convertAudio from '../tools/audio/convert-audio/handler';
import trimAudio from '../tools/audio/trim-audio/handler';
import replaceAudio from '../tools/video/replace-audio/handler';
import {
  clip,
  clip as fixtureClip,
  ffmpeg as fixtureFfmpeg,
  ffprobe as fixtureFfprobe,
  noFfmpeg,
  probe as fixtureProbe,
  silence,
  tone,
} from './fixtures/media';
import { ffmpegEngines } from './fixtures/engines';
import { gifDelays, gifPlays } from 'offlane-core/shared/gif';
import { lengthAt, parseSpeed, tempoSteps } from 'offlane-core/shared/speed';
import { boxOf, dragBox, isWhole, shapeBox } from 'offlane-core/shared/cropBox';
import {
  aspectPlan,
  barsOf,
  fitFrame,
  largestPart,
  parseRatio,
} from 'offlane-core/shared/aspectFrame';
import {
  atHeight,
  atWidth,
  fitInside,
  maxSide,
  parseSize,
  withinLimits,
} from 'offlane-core/shared/frameSize';
import { audioFileInfo, audioTracks, frameAt, waveform } from '../main/media';
import {
  formatName,
  originalFile,
  soundDetails,
  tagLine,
  trackDetails,
} from 'offlane-core/shared/audioTracks';
import { optionsFor } from 'offlane-core/tools/video/download-video/options';
import { fileKindOf } from 'offlane-core/shared/fileKinds';
import { resolveOutputs } from '../main/tools/outputs';
import { run as runProgram } from '../main/engine/runner';
import {
  type HandlerContext,
  audioArgs,
  audioFormats,
  h264Args,
  vorbisQuality,
  probeMedia,
  timeRange,
  videoArgs,
  videoFormats,
} from '../tools/backend';

const target = `${{ darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform as string]}-${process.arch}`;
const bundledBinDir = path.resolve('vendor', target, 'bin');
const hasEngine = existsSync(path.join(bundledBinDir, 'yt-dlp'));
/** The toolkits a development checkout has in vendor/, as the app sees them. */
const vendorStore = (root: string) =>
  new ToolkitStore(root, vendorToolkits(bundledBinDir));

let tmp: string;
let server: http.Server;
let base: string;
/** Bytes per second the "slow" route sends, so a download can be caught
 *  half way. */
const slowRate = 64 * 1024;
const served: { path: string; range?: string }[] = [];
/** The next request for a file under /refuse/ is refused (HTTP 403), as
 *  YouTube refuses links whose challenge wasn't solved. */
let refuseNext = false;

before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'theoneapp-test-'));
  const media = path.join(tmp, 'media');
  await fs.mkdir(media);
  if (hasEngine) {
    // A short clip with video and audio, made by the bundled LGPL ffmpeg
    // with its own encoders.
    const result = spawnSync(path.join(bundledBinDir, 'ffmpeg'), [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=4:size=320x240:rate=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=4',
      '-c:v',
      'mpeg4',
      '-q:v',
      '2',
      '-c:a',
      'aac',
      '-shortest',
      path.join(media, 'clip.mp4'),
    ]);
    assert.equal(result.status, 0, String(result.stderr));
    // A bigger file for the slow route, so it takes a few seconds.
    await fs.writeFile(
      path.join(media, 'big.mp4'),
      Buffer.concat([
        await fs.readFile(path.join(media, 'clip.mp4')),
        Buffer.alloc(2 * 1024 * 1024),
      ]),
    );
  }

  server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    served.push({ path: url.pathname, range: request.headers.range });
    if (url.pathname === '/gone.zip') {
      response.writeHead(404).end();
      return;
    }
    if (url.pathname.startsWith('/refuse/') && refuseNext) {
      refuseNext = false;
      response.writeHead(403).end();
      return;
    }
    const slow = url.pathname.startsWith('/slow/');
    const refusing = url.pathname.startsWith('/refuse/');
    const file = path.join(
      tmp,
      slow || refusing ? 'media' : '',
      url.pathname.replace(/^\/(slow\/|refuse\/)?/, ''),
    );
    if (!file.startsWith(tmp) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    const size = statSync(file).size;
    const range = /bytes=(\d+)-/.exec(request.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    response.writeHead(range ? 206 : 200, {
      'Content-Type': file.endsWith('.mp4')
        ? 'video/mp4'
        : 'application/octet-stream',
      'Content-Length': size - start,
      'Accept-Ranges': 'bytes',
      ...(range
        ? { 'Content-Range': `bytes ${start}-${size - 1}/${size}` }
        : {}),
    });
    const stream = createReadStream(file, {
      start,
      highWaterMark: slow ? slowRate / 4 : 64 * 1024,
    });
    if (!slow) {
      stream.pipe(response);
      return;
    }
    stream.on('data', (chunk) => {
      stream.pause();
      response.write(chunk);
      setTimeout(() => stream.resume(), 250);
    });
    stream.on('end', () => response.end());
    response.on('close', () => stream.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('arguments', () => {
  test('only http(s) links are accepted', () => {
    assert.throws(() => validateUrl('file:///etc/passwd'));
    assert.throws(() => validateUrl('--exec=rm -rf ~'));
    assert.throws(() => validateUrl('javascript:alert(1)'));
    assert.equal(
      validateUrl(' https://example.com/v '),
      'https://example.com/v',
    );
  });

  test('the URL always follows "--" and config files are ignored', () => {
    const args = buildDownloadArgs({
      bin: {
        ytdlp: 'yt-dlp',
        ffmpegDir: '/ff',
        ffmpeg: null,
        pathDirs: [],
      },
      settings: defaultSettings('/out'),
      quality: '1080',
      subtitles: true,
      outputDir: '/out',
      tempDir: '/tmp/job',
      source: { url: 'https://example.com/v' },
    });
    assert.equal(args.at(-2), '--');
    assert.equal(args.at(-1), 'https://example.com/v');
    for (const flag of ['--ignore-config', '--no-plugin-dirs', '--no-update']) {
      assert.ok(args.includes(flag), flag);
    }
    assert.equal(args[args.indexOf('--ffmpeg-location') + 1], '/ff');
    assert.ok(args.includes('--embed-subs'));
    // What yt-dlp runs on is its own business: no runtime is chosen for it.
    assert.ok(!args.some((arg) => arg.startsWith('--js-runtimes')));
    // --no-quiet must come after --print, which implies --quiet.
    assert.ok(args.lastIndexOf('--no-quiet') > args.lastIndexOf('--print'));
  });
  test("a chosen browser's sign-ins are used, and only a known browser", () => {
    const argsWith = (cookiesBrowser: string) =>
      buildDownloadArgs({
        bin: {
          ytdlp: 'yt-dlp',
          ffmpegDir: null,
          ffmpeg: null,
          pathDirs: [],
        },
        settings: { ...defaultSettings('/out'), cookiesBrowser },
        quality: 'best',
        subtitles: false,
        outputDir: '/out',
        tempDir: '/tmp/job',
        source: { url: 'https://www.instagram.com/p/x/' },
      });
    const chrome = argsWith('chrome');
    assert.equal(
      chrome[chrome.indexOf('--cookies-from-browser') + 1],
      'chrome',
    );
    assert.ok(!argsWith('').includes('--cookies-from-browser'));
    // Never passed through, even if a bad value got into the file.
    assert.ok(!argsWith('--exec=rm').includes('--cookies-from-browser'));
    const settings = defaultSettings('/out');
    assert.equal(
      mergeSettings(settings, { cookiesBrowser: 'safari' }).cookiesBrowser,
      'safari',
    );
    assert.equal(
      mergeSettings(settings, { cookiesBrowser: '' }).cookiesBrowser,
      '',
    );
    assert.throws(() =>
      mergeSettings(settings, { cookiesBrowser: '--exec=rm -rf ~' }),
    );
  });
});

describe('download options from a lookup', () => {
  const video = (info: Record<string, unknown>) => {
    const found = toProbeResult('https://example.com/v', {
      title: 'A video',
      ...info,
    });
    assert.equal(found.kind, 'video');
    return found;
  };
  const stream = (height: number | null, vcodec = 'avc1', acodec = 'mp4a') => ({
    format_id: String(height),
    ext: 'mp4',
    height,
    vcodec,
    acodec,
  });
  const choices = (options: Record<string, { kind: string }>, key: string) => {
    const setting = options[key];
    return setting?.kind === 'select'
      ? (setting as unknown as { options: string[] }).options
      : setting?.kind;
  };

  test('quality offers every height the video has', () => {
    const found = video({
      formats: [stream(1080), stream(720), stream(360), stream(null, 'none')],
    });
    const { options, audio } = optionsFor(found, 'Video');
    assert.equal(audio, false);
    assert.deepEqual(choices(options, 'quality'), [
      'Best',
      '1080p',
      '720p',
      '360p',
    ]);
    assert.equal(
      options.quality?.kind === 'select' && options.quality.value,
      '1080p',
    );
    // No subtitles on offer, so no toggle.
    assert.equal(options.subtitles, undefined);
  });

  test('qualities are labelled by the short side, with high frame rates', () => {
    const sized = (width: number, height: number, fps: number) => ({
      ...stream(height),
      width,
      fps,
    });
    const found = video({
      formats: [
        sized(1080, 1920, 60),
        sized(1080, 1920, 30),
        sized(720, 1280, 30),
        sized(360, 640, 30),
      ],
    });
    const { options, heights } = optionsFor(found, 'Video');
    assert.deepEqual(choices(options, 'quality'), [
      'Best',
      '1080p60',
      '720p',
      '360p',
    ]);
    // Labelled by the short side, but downloaded by the real height.
    assert.equal(heights['1080p60'], 1920);
    assert.equal(
      options.quality?.kind === 'select' && options.quality.value,
      '1080p60',
    );
  });

  test('any sensible height is a quality the downloader takes', () => {
    for (const ok of ['best', 'audio', '144', '1080', '4320']) {
      assert.ok(isQualityPreset(ok), ok);
    }
    for (const bad of ['', '0', '1080p', '-1', '123456', 1080, null]) {
      assert.ok(!isQualityPreset(bad), String(bad));
    }
  });

  test('a video with one height has nothing to choose', () => {
    const { options } = optionsFor(video({ formats: [stream(720)] }), 'Video');
    assert.deepEqual(choices(options, 'quality'), ['Best', '720p']);
    const single = optionsFor(video({ formats: [stream(null)] }), 'Video');
    assert.equal(choices(single.options, 'quality'), 'info');
  });

  test('audio only drops quality and subtitles', () => {
    const found = video({
      formats: [stream(1080)],
      subtitles: { en: [], live_chat: [] },
    });
    assert.deepEqual(found.subtitleLanguages, ['en']);
    assert.ok(optionsFor(found, 'Video').options.subtitleTrack);
    const { options, audio } = optionsFor(found, 'Audio Only');
    assert.equal(audio, true);
    assert.equal(options.quality, undefined);
    assert.equal(options.subtitleTrack, undefined);
  });

  test('a link with one kind of stream offers no Download choice', () => {
    const music = optionsFor(
      video({ formats: [stream(null, 'none', 'opus')] }),
      'Video',
    );
    assert.equal(music.audio, true);
    assert.equal(choices(music.options, 'download'), 'info');
    assert.equal(music.options.quality, undefined);
    const silent = optionsFor(
      video({ formats: [stream(720, 'avc1', 'none')] }),
      'Audio Only',
    );
    assert.equal(silent.audio, false);
    assert.equal(choices(silent.options, 'download'), 'info');
  });

  test('subtitles offer every language there is, and none by default', () => {
    const none = video({ formats: [stream(720)] });
    assert.equal(optionsFor(none, 'Video').options.subtitleTrack, undefined);
    const found = video({
      formats: [stream(720)],
      subtitles: { fr: [], 'en-GB': [], live_chat: [] },
    });
    const { options, subtitleTracks } = optionsFor(found, 'Video');
    assert.deepEqual(choices(options, 'subtitleTrack'), [
      'None',
      'British English',
      'French',
    ]);
    assert.equal(
      (options.subtitleTrack as unknown as { value: string }).value,
      'None',
    );
    assert.deepEqual(subtitleTracks['French'], {
      code: 'fr',
      auto: false,
    });
    // A lookup from an older build, kept with a tab, lists no languages.
    const { subtitleLanguages: _, ...older } = found;
    assert.equal(
      optionsFor(older as typeof found, 'Video').options.subtitleTrack,
      undefined,
    );
  });

  test('captions made from the speech come after written subtitles', () => {
    const found = video({
      formats: [stream(720)],
      subtitles: { fr: [] },
      // The spoken language, and translations of it, which are left out.
      automatic_captions: { 'en-orig': [], en: [], de: [], fr: [] },
    });
    assert.deepEqual(found.autoCaptionLanguages, ['en-orig']);
    const { options, subtitleTracks } = optionsFor(found, 'Video');
    assert.deepEqual(choices(options, 'subtitleTrack'), [
      'None',
      'French',
      'English (Auto-generated)',
    ]);
    assert.deepEqual(subtitleTracks['English (Auto-generated)'], {
      code: 'en-orig',
      auto: true,
    });
    // Most videos have only these, and still get the choice.
    const spokenOnly = video({
      formats: [stream(720)],
      automatic_captions: { 'en-orig': [], de: [] },
    });
    assert.deepEqual(
      choices(optionsFor(spokenOnly, 'Video').options, 'subtitleTrack'),
      ['None', 'English (Auto-generated)'],
    );
  });

  test('audio languages are offered when there is more than one', () => {
    const dubbed = (language: string, note: string, preference: number) => ({
      ...stream(null, 'none', 'mp4a'),
      format_id: `audio-${language}`,
      language,
      language_preference: preference,
      format_note: note,
    });
    const found = video({
      formats: [
        stream(1080, 'avc1', 'none'),
        dubbed('es-US', 'Spanish (United States)', -1),
        dubbed('en', 'English original', 10),
        dubbed('en', 'English original, low', 10),
      ],
    });
    assert.deepEqual(found.audioLanguages, [
      { code: 'en', original: true },
      { code: 'es-US', original: false },
    ]);
    const { options, audioTracks, originalLanguage } = optionsFor(
      found,
      'Video',
    );
    // The original first, and chosen unless another is.
    assert.deepEqual(choices(options, 'audioTrack'), [
      'English (Original)',
      'Spanish (United States)',
    ]);
    assert.equal(
      (options.audioTrack as unknown as { value: string }).value,
      'English (Original)',
    );
    assert.equal(audioTracks['Spanish (United States)'], 'es-US');
    assert.equal(originalLanguage, 'en');
    // Saving only the audio still picks its language.
    assert.ok(optionsFor(found, 'Audio Only').options.audioTrack);
    // One language, or none named: nothing to choose.
    const single = video({
      formats: [stream(720), dubbed('en', 'English original', 10)],
    });
    assert.equal(optionsFor(single, 'Video').options.audioTrack, undefined);
    assert.equal(
      optionsFor(video({ formats: [stream(720)] }), 'Video').options.audioTrack,
      undefined,
    );
  });

  test('the chosen tracks survive from the page to the download', () => {
    // As the page sends them, through the same check the IPC handler uses.
    const clean = cleanDownloadRequest({
      url: 'https://example.com/v',
      quality: '1080',
      subtitleLanguage: 'en-orig',
      subtitleAuto: true,
      audioLanguage: 'es-US',
      originalLanguage: 'en',
    });
    assert.equal(clean.subtitleLanguage, 'en-orig');
    assert.equal(clean.subtitleAuto, true);
    assert.equal(clean.audioLanguage, 'es-US');
    assert.equal(clean.originalLanguage, 'en');
    // Anything that isn't a language code goes no further.
    const sneaky = cleanDownloadRequest({
      url: 'https://example.com/v',
      quality: '1080',
      subtitleLanguage: 'en.*,--exec=rm',
      audioLanguage: 'en]+ba',
    });
    assert.equal(sneaky.subtitleLanguage, undefined);
    assert.equal(sneaky.audioLanguage, undefined);
  });

  test('the chosen tracks are what yt-dlp is asked for', () => {
    const argsFor = (input: {
      quality?: '1080' | 'audio';
      subtitleLanguage?: string;
      audio?: { language?: string; original?: string };
    }) =>
      buildDownloadArgs({
        bin: { ytdlp: 'yt-dlp', ffmpegDir: null, ffmpeg: null, pathDirs: [] },
        settings: defaultSettings('/out'),
        quality: input.quality ?? '1080',
        subtitles: false,
        subtitleLanguage: input.subtitleLanguage,
        audio: input.audio,
        outputDir: '/out',
        tempDir: '/tmp/job',
        source: { url: 'https://example.com/v' },
      });
    const after = (args: string[], flag: string) =>
      args[args.indexOf(flag) + 1];

    // A dub: it plays first, the original is saved beside it, and either
    // falls back to what there is.
    const dub = argsFor({ audio: { language: 'es-US', original: 'en' } });
    assert.equal(
      after(dub, '-f'),
      'bv*[height<=1080]+ba[language=es-US]+ba[language=en]/' +
        'bv*[height<=1080]+ba[language=es-US]/' +
        'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b',
    );
    assert.ok(dub.includes('--audio-multistreams'));
    // The original chosen: one track, no second.
    const original = argsFor({ audio: { language: 'en', original: 'en' } });
    assert.ok(!original.includes('--audio-multistreams'));
    assert.match(
      after(original, '-f'),
      /^bv\*\[height<=1080\]\+ba\[language=en\]\//,
    );
    // Audio only: just the language chosen.
    assert.equal(
      after(argsFor({ quality: 'audio', audio: { language: 'es-US' } }), '-f'),
      'ba[language=es-US]/ba/b',
    );
    // Nothing chosen: as before.
    assert.equal(
      after(argsFor({}), '-f'),
      'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b',
    );
    assert.ok(!argsFor({}).includes('--write-subs'));
    // One subtitle language, matched exactly.
    const subs = argsFor({ subtitleLanguage: 'pt-BR' });
    assert.ok(subs.includes('--embed-subs'));
    assert.equal(after(subs, '--sub-langs'), '^pt\\-BR$');
    assert.ok(subs.includes('--write-subs'));
    assert.ok(!subs.includes('--write-auto-subs'));
    // The site's own captions are asked for as such.
    const auto = buildDownloadArgs({
      bin: { ytdlp: 'yt-dlp', ffmpegDir: null, ffmpeg: null, pathDirs: [] },
      settings: defaultSettings('/out'),
      quality: '1080',
      subtitles: false,
      subtitleLanguage: 'en-orig',
      subtitleAuto: true,
      outputDir: '/out',
      tempDir: '/tmp/job',
      source: { url: 'https://example.com/v' },
    });
    assert.ok(auto.includes('--write-auto-subs'));
    assert.ok(!auto.includes('--write-subs'));
    assert.equal(after(auto, '--sub-langs'), '^en\\-orig$');
  });

  test('a playlist shows its size and the usual choices', () => {
    const found = toProbeResult('https://example.com/list', {
      _type: 'playlist',
      title: 'A list',
      entries: [
        { url: 'https://example.com/1', title: 'One' },
        { url: 'https://example.com/2', title: 'Two' },
      ],
    });
    const { options } = optionsFor(found, 'Video');
    assert.equal(
      options.items?.kind === 'info' && options.items.value,
      '2 videos',
    );
    assert.equal((choices(options, 'quality') as string[]).length, 9);
  });
});

describe('chaining tools', () => {
  const toolJob = '11111111-1111-4111-8111-111111111111';
  const download = '22222222-2222-4222-8222-222222222222';
  const sources = {
    toolOutputs: (id: string) =>
      id === toolJob ? ['/out/a-compressed.mp4', '/out/a-compressed.wav'] : [],
    download: (id: string) =>
      id === download
        ? ({ status: 'completed', outputPath: '/out/video.mp4' } as Job)
        : undefined,
  };

  test('earlier outputs resolve to paths from our own records', () => {
    assert.deepEqual(
      resolveOutputs(
        [
          { source: 'tool', jobId: toolJob, index: 1 },
          { source: 'download', jobId: download, index: 0 },
        ],
        sources,
      ),
      ['/out/a-compressed.wav', '/out/video.mp4'],
    );
    assert.deepEqual(resolveOutputs(undefined, sources), []);
  });

  test('unknown, unfinished or malformed references are refused', () => {
    const refuse = (outputs: unknown, message: RegExp) =>
      assert.throws(() => resolveOutputs(outputs, sources), message);
    refuse([{ source: 'tool', jobId: toolJob, index: 2 }], /no longer/);
    refuse([{ source: 'tool', jobId: download, index: 0 }], /no longer/);
    refuse([{ source: 'download', jobId: download, index: 1 }], /no longer/);
    refuse([{ source: 'disk', jobId: toolJob, index: 0 }], /Invalid/);
    refuse([{ source: 'tool', jobId: '/etc/passwd', index: 0 }], /Invalid/);
    refuse([{ source: 'tool', jobId: toolJob, index: -1 }], /Invalid/);
    refuse('nope', /Invalid/);
    const unfinished = {
      ...sources,
      download: () => ({ status: 'downloading' }) as Job,
    };
    assert.throws(
      () =>
        resolveOutputs(
          [{ source: 'download', jobId: download, index: 0 }],
          unfinished,
        ),
      /no longer/,
    );
  });

  test('file kinds come from the extension', () => {
    assert.equal(fileKindOf('clip.MP4'), 'video');
    assert.equal(fileKindOf('song.m4a'), 'audio');
    assert.equal(fileKindOf('photo.heic'), 'image');
    assert.equal(fileKindOf('doc.pdf'), 'pdf');
    assert.equal(fileKindOf('notes.srt'), 'file');
    assert.equal(fileKindOf('README'), 'file');
  });

  test("every tool's accepts matches its page's input", () => {
    const helpers: Record<string, string[]> = {
      dropVideos: ['video'],
      dropAudio: ['audio'],
      dropImages: ['image'],
      dropPdfs: ['pdf'],
      dropFiles: ['file'],
    };
    const mimes: Record<string, string> = {
      'video/*': 'video',
      'audio/*': 'audio',
      'image/*': 'image',
      'application/pdf': 'pdf',
      '*/*': 'file',
    };
    const root = path.resolve('src/tools');
    let checked = 0;
    for (const group of readdirSync(root)) {
      const groupDir = path.join(root, group);
      if (!statSync(groupDir).isDirectory()) continue;
      for (const tool of readdirSync(groupDir)) {
        const dir = path.join(groupDir, tool);
        if (!existsSync(path.join(dir, 'page.tsx'))) continue;
        const page = readFileSync(path.join(dir, 'page.tsx'), 'utf8');
        const declaredKinds = catalog.find(
          ({ manifest }) => manifest.id === tool,
        )?.manifest.accepts;
        // Allowing for a wrapper such as ordered(dropVideos()) or withFolders().
        const input =
          /input:\s*(?:(?:ordered|withSizes|withFolders)\()?(drop\w*)\(([^)]*)\)/.exec(
            page,
          );
        const accepts: string[] | null = declaredKinds ?? null;
        if (!input) {
          // A PDF screen takes files through its Desk, of the Desk's kind:
          // PDFs unless the screen, in any of its files, says another.
          if (/\bDesk\b/.test(page)) {
            const screens = readdirSync(dir)
              .filter((file) => file.endsWith('.tsx'))
              .map((file) => readFileSync(path.join(dir, file), 'utf8'))
              .join('\n');
            const kind = /\bkind="(\w+)"/.exec(screens)?.[1] ?? 'pdf';
            assert.deepEqual(accepts, [kind], tool);
            checked += 1;
            continue;
          }
          assert.equal(accepts, null, `${tool} takes no files`);
          continue;
        }
        // A list of types built in code, as Translate's from its documents'
        // extensions, can't be read here: only that it accepts something.
        const literal = /'[^']*',\s*'([^']*)'/.exec(input[2]);
        if (input[1] === 'drop' && !literal) {
          assert.ok(accepts && accepts.length > 0, `${tool} accepts nothing`);
          checked += 1;
          continue;
        }
        const expected =
          input[1] === 'drop'
            ? [
                ...new Set(
                  (/'[^']*',\s*'([^']*)'/.exec(input[2])?.[1] ?? '')
                    .split(',')
                    .map((mime) => mimes[mime.trim()])
                    .filter(Boolean),
                ),
              ]
            : helpers[input[1]];
        assert.deepEqual(accepts, expected, tool);
        checked += 1;
      }
    }
    assert.ok(checked >= 37, `checked ${checked} tools`);
  });
});

describe('errors', () => {
  test('common failures are classified', () => {
    const cases: [string, string][] = [
      ['ERROR: [youtube] x: Sign in to confirm your age', 'auth_required'],
      ['ERROR: Unsupported URL: https://example.com', 'unsupported_url'],
      [
        'ERROR: unable to download video data: HTTP Error 429: Too Many Requests',
        'rate_limited',
      ],
      ["ERROR: Postprocessing: Unknown encoder 'libx264'", 'missing_codec'],
      ['ERROR: [blog] Unable to download webpage: timed out', 'network'],
    ];
    for (const [line, category] of cases) {
      assert.equal(classifyError([line]).category, category, line);
    }
    assert.equal(
      classifyError(["Unknown encoder 'libx264'"]).action,
      'install_full_ffmpeg',
    );
    // A site that wants a sign-in offers the browser's.
    const instagram = classifyError([
      'ERROR: [Instagram] CzT1z6eMnS7: Instagram sent an empty media response. Check if this post is accessible in your browser without being logged-in. If it is not, then use --cookies-from-browser or --cookies for the authentication.',
    ]);
    assert.equal(instagram.category, 'auth_required');
    assert.equal(instagram.action, 'use_browser_cookies');
    // Its sign-ins unreadable: Safari without Full Disk Access, or none.
    const safari = classifyError([
      "ERROR: [Errno 1] Operation not permitted: '/Users/me/Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies'",
    ]);
    assert.equal(safari.category, 'browser_blocked');
    assert.match(safari.message, /Full Disk Access/);
    assert.equal(
      classifyError([
        "ERROR: could not find chrome cookies database in '/Users/me/Library/Application Support/Google/Chrome'",
      ]).category,
      'browser_cookies',
    );
    // "log in" must not match inside "blog in".
    assert.notEqual(
      classifyError(['ERROR: [blog in a box] x: Video unavailable']).category,
      'auth_required',
    );
  });

  test('network and unknown failures say why, plainly and briefly', () => {
    const say = (line: string) => classifyError([line]).message;
    assert.equal(
      say('ERROR: [download] Got error: The read operation timed out'),
      'The site took too long to respond.',
    );
    assert.equal(
      say(
        "ERROR: [youtube] jNQXAC9IVRw: Unable to download API page: HTTPSConnection(host='www.youtube.com', port=443): Failed to resolve 'www.youtube.com' (nodename nor servname provided, or not known)",
      ),
      'Couldn’t reach youtube.com. Check your internet connection.',
    );
    assert.equal(
      classifyError(["ERROR: [youtube] x: Failed to resolve 'www.youtube.com'"])
        .category,
      'network',
    );
    assert.equal(
      reason(
        "ERROR: [generic] abc: Unable to download webpage: <urlopen error [Errno 60] Operation timed out> (caused by URLError(TimeoutError(60, 'Operation timed out')))",
      ),
      'The site took too long to respond.',
    );
    const unknown = classifyError([
      'ERROR: [vimeo] 123: something odd happened',
    ]);
    assert.equal(unknown.category, 'unknown');
    assert.equal(unknown.message, 'Something odd happened.');
    // Python's names go, and a long reason is cut at a word.
    assert.equal(
      reason("ERROR: [x] y: Foo failed: Session(id='a1', retry=3): bad state"),
      'Foo failed: bad state.',
    );
    const long = reason(`ERROR: ${'word '.repeat(60)}`);
    assert.ok(long.length <= 101 && long.endsWith('…'), long);
    assert.equal(reason('ERROR: '), 'Something went wrong. Try again.');
  });
});

describe('progress', () => {
  test('one bar across video, audio and merge never goes backwards', () => {
    const tracker = new ProgressTracker();
    const lines = [
      '__R__"137+140"',
      '__P__{"fmt":"137","p":{"status":"downloading","downloaded_bytes":50,"total_bytes":100}}',
      '__P__{"fmt":"137","p":{"status":"finished","downloaded_bytes":100,"total_bytes":100}}',
      '__P__{"fmt":"140","p":{"status":"downloading","downloaded_bytes":10,"total_bytes":100}}',
      '__PP__{"pp":"Merger","status":"started"}',
      '__F__"/out/a.mp4"',
    ];
    let last = -1;
    for (const line of lines) {
      tracker.feed(parseLine(line));
      const percent = tracker.snapshot().percent ?? 0;
      assert.ok(percent >= last, `${percent} after ${last}`);
      last = percent;
    }
    assert.equal(last, 100);
  });
});

describe(
  'downloads (real yt-dlp + ffmpeg)',
  { skip: !hasEngine && 'run npm run fetch-binaries first' },
  () => {
    const settings = (out: string): Settings => ({
      ...defaultSettings(out),
      embedMetadata: false,
    });

    async function newManager(name: string) {
      const out = path.join(tmp, name, 'out');
      const manager = new DownloadManager({
        getBinaries: () =>
          resolveBinaries(vendorStore(path.join(tmp, name, 'toolkits')), {
            // vendor/'s yt-dlp, as if the person had installed it.
            forJob: () => ({
              ytdlp: path.join(bundledBinDir, 'yt-dlp', 'yt-dlp'),
              pathDirs: [path.join(bundledBinDir, 'yt-dlp')],
            }),
          }),
        getSettings: () => settings(out),
        workDir: path.join(tmp, name, 'work'),
      });
      return { manager, out };
    }

    /** Resolves with the job once it reaches one of `statuses`. */
    const waitFor = (
      manager: DownloadManager,
      id: string,
      statuses: string[],
      ms = 60_000,
    ) =>
      new Promise<Job>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`timed out waiting for ${statuses}`)),
          ms,
        );
        const check = (job: Job) => {
          if (job.id === id && statuses.includes(job.status)) {
            clearTimeout(timer);
            manager.off('job-updated', check);
            resolve(job);
          }
        };
        manager.on('job-updated', check);
        const now = manager.get(id);
        if (now) check(now);
      });

    test('probes and downloads a single file', async () => {
      const { manager, out } = await newManager('single');
      const info = await manager.probe(`${base}/media/clip.mp4`);
      assert.equal(info.kind, 'video');
      const [job] = manager.enqueue([
        {
          url: `${base}/media/clip.mp4`,
          quality: 'best',
          probeToken: info.probeToken,
        },
      ]);
      const done = await waitFor(manager, job.id, ['completed', 'failed']);
      assert.equal(done.status, 'completed', done.error?.raw ?? '');
      assert.ok(done.outputPath && existsSync(done.outputPath));
      assert.ok(done.outputPath.startsWith(out));
      await manager.shutdown();
    });

    test('demo links run their flows offline', async () => {
      assert.equal(isDemo('https://demo.test/video'), false, 'off by default');
      setDemo(true);
      try {
        const { manager, out } = await newManager('demo');
        const info = await manager.probe('https://demo.test/video');
        assert.equal(info.kind, 'video');
        assert.equal(info.kind === 'video' && info.duration, 201);
        assert.match(info.title, /^Ben Shelton vs Tommy Paul/);
        assert.match(info.thumbnailImage ?? '', /^data:image\/jpeg/);
        const [job] = manager.enqueue([
          {
            url: 'https://demo.test/video',
            quality: 'best',
            probeToken: info.probeToken,
          },
        ]);
        const done = await waitFor(manager, job.id, ['completed', 'failed']);
        assert.equal(done.status, 'completed', done.error?.raw ?? '');
        assert.ok(done.outputPath?.startsWith(out));
        assert.ok(done.outputPath && existsSync(done.outputPath));

        const playlist = await manager.probe('https://demo.test/playlist');
        assert.equal(
          playlist.kind === 'playlist' && playlist.entries.length,
          3,
        );

        const failing: [string, string][] = [
          ['timeout', 'The site took too long to respond.'],
          [
            'offline',
            'Couldn’t reach youtube.com. Check your internet connection.',
          ],
          ['sign-in', 'This content needs you to be signed in to the site.'],
        ];
        for (const [flow, message] of failing) {
          await assert.rejects(
            manager.probe(`https://demo.test/${flow}`),
            (error: Error) => error.message === message,
            flow,
          );
        }

        const broken = await manager.probe('https://demo.test/download-fail');
        const [failed] = manager.enqueue([
          {
            url: 'https://demo.test/download-fail',
            quality: 'best',
            probeToken: broken.probeToken,
          },
        ]);
        // A timeout is retried later, so it goes back to the queue.
        await waitFor(manager, failed.id, ['downloading']);
        const after = await waitFor(manager, failed.id, ['failed', 'queued']);
        assert.equal(
          after.error?.message,
          'The site took too long to respond.',
        );
        await manager.shutdown();
      } finally {
        setDemo(false);
      }
    });

    test('links a site refuses are looked up again, once', async () => {
      const { manager } = await newManager('refused');
      const url = `${base}/refuse/clip.mp4`;
      const info = await manager.probe(url);
      // The preview's saved links are refused when downloaded from...
      refuseNext = true;
      served.length = 0;
      const [job] = manager.enqueue([
        { url, quality: 'best', probeToken: info.probeToken },
      ]);
      // ...so it is looked up again and downloads.
      const done = await waitFor(manager, job.id, ['completed', 'failed']);
      assert.equal(done.status, 'completed', done.error?.raw ?? '');
      assert.equal(done.attempts, 2);
      assert.equal(refuseNext, false, 'the refused request was made');
      await manager.shutdown();
    });

    test('extracts audio with ffmpeg', async () => {
      const { manager } = await newManager('audio');
      const [job] = manager.enqueue([
        { url: `${base}/media/clip.mp4`, quality: 'audio' },
      ]);
      const done = await waitFor(manager, job.id, ['completed', 'failed']);
      assert.equal(done.status, 'completed', done.error?.raw ?? '');
      assert.match(done.outputPath ?? '', /\.(m4a|aac|mp3|opus|ogg)$/);
      await manager.shutdown();
    });

    test('pause keeps the partial file and resume continues it', async () => {
      const { manager } = await newManager('resume');
      const [job] = manager.enqueue([
        { url: `${base}/slow/big.mp4`, quality: 'best' },
      ]);
      await waitFor(manager, job.id, ['downloading']);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      manager.pause(job.id);
      await waitFor(manager, job.id, ['paused']);
      const tempDir = path.join(tmp, 'resume', 'work', 'jobs', job.id);
      assert.ok(readdirSync(tempDir).some((name) => name.endsWith('.part')));
      served.length = 0;
      manager.resume(job.id);
      const done = await waitFor(
        manager,
        job.id,
        ['completed', 'failed'],
        120_000,
      );
      assert.equal(done.status, 'completed', done.error?.raw ?? '');
      assert.ok(
        served.some(
          (request) =>
            request.path === '/slow/big.mp4' &&
            request.range &&
            !request.range.startsWith('bytes=0-'),
        ),
        'the resumed download asked for the rest of the file',
      );
      await manager.shutdown();
    });

    test('cancel stops the process and removes partial files', async () => {
      const { manager, out } = await newManager('cancel');
      const [job] = manager.enqueue([
        { url: `${base}/slow/big.mp4`, quality: 'best' },
      ]);
      await waitFor(manager, job.id, ['downloading']);
      manager.cancel(job.id);
      await waitFor(manager, job.id, ['canceled']);
      assert.ok(!existsSync(path.join(tmp, 'cancel', 'work', 'jobs', job.id)));
      assert.deepEqual(existsSync(out) ? readdirSync(out) : [], []);
      await manager.shutdown();
    });
  },
);

describe(
  'toolkit installer',
  {
    skip: process.platform === 'win32' && 'uses shell scripts as fake binaries',
  },
  () => {
    /** Zips a fake ffmpeg (printing `config`) and ffprobe under a nested
     *  folder, as BtbN lays them out; returns its url and sha256. */
    async function fakeArchive(name: string, config: string) {
      const dir = path.join(tmp, `src-${name}`, 'ffmpeg-fake', 'bin');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        path.join(dir, 'ffmpeg'),
        `#!/bin/sh\necho "configuration: ${config}"\n`,
        { mode: 0o755 },
      );
      await fs.writeFile(
        path.join(dir, 'ffprobe'),
        '#!/bin/sh\necho "ffprobe version 9.9.9 Copyright (c) the FFmpeg developers"\n',
        { mode: 0o755 },
      );
      const zip = path.join(tmp, `${name}.zip`);
      const result = spawnSync('zip', ['-qr', zip, 'ffmpeg-fake'], {
        cwd: path.join(tmp, `src-${name}`),
      });
      assert.equal(result.status, 0, 'the zip command is needed');
      const hash = createHash('sha256')
        .update(await fs.readFile(zip))
        .digest('hex');
      return { url: `${base}/${name}.zip`, sha256: hash };
    }

    /** A Media release from one archive: ffmpeg and ffprobe picked out by
     *  name, and checked to be `variant`. */
    const release = (
      archive: { url: string; sha256: string },
      variant: 'gpl' | 'lgpl' = 'gpl',
      version = '9.9.9',
    ): ToolkitRelease => ({
      version,
      host: 'localhost',
      archives: [
        {
          ...archive,
          size: 1,
          pick: [{ name: 'ffmpeg' }, { name: 'ffprobe' }],
        },
      ],
      binaries: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' },
      checks: [
        variant === 'gpl'
          ? {
              binary: 'ffmpeg',
              args: ['-buildconf'],
              expect: '--enable-gpl',
              message: 'isn’t the full build',
            }
          : {
              binary: 'ffmpeg',
              args: ['-buildconf'],
              forbid: '--enable-(gpl|nonfree)\\b',
            },
        { binary: 'ffprobe', args: ['-version'], expect: '^ffprobe version' },
      ],
    });

    /** A stand-in for vendor/'s LGPL build, as a development override. */
    const lgplDir = () => path.join(tmp, 'lgpl-bin');
    before(async () => {
      await fs.mkdir(lgplDir(), { recursive: true });
      for (const name of ['ffmpeg', 'ffprobe']) {
        await fs.writeFile(path.join(lgplDir(), name), '#!/bin/sh\n', {
          mode: 0o755,
        });
      }
    });
    const store = (root: string, withVendor = true) =>
      new ToolkitStore(
        root,
        withVendor
          ? {
              media: {
                id: 'media',
                variant: 'lgpl',
                version: 'vendor',
                dir: lgplDir(),
                binaries: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' },
                size: null,
                source: 'development',
              },
            }
          : {},
      );

    const leftovers = (root: string) => {
      const dir = path.join(root, 'media');
      return existsSync(dir)
        ? readdirSync(dir).filter((name) => name.startsWith('.staging'))
        : [];
    };

    test('installs a build, switches to it, and removes it again', async () => {
      const root = path.join(tmp, 'tk-ok');
      const toolkits = store(root);
      const good = await fakeArchive('good', '--enable-gpl --enable-libx264');
      const installer = new ToolkitInstaller(toolkits);
      const states: string[] = [];
      installer.on('state', (_id, state) => states.push(state.state));

      assert.equal(resolveFfmpeg(toolkits)?.variant, 'lgpl');
      const installed = await installer.install('media', 'gpl', [
        release(good),
      ]);
      assert.equal(installed.version, '9.9.9');
      const resolved = resolveFfmpeg(toolkits);
      assert.equal(resolved?.variant, 'gpl');
      assert.equal(resolved?.version, '9.9.9');
      assert.ok(resolved?.ffmpeg.startsWith(path.join(root, 'media')));
      for (const state of [
        'downloading',
        'verifying',
        'extracting',
        'checking',
      ])
        assert.ok(states.includes(state), state);
      assert.deepEqual(leftovers(root), []);
      assert.ok((installed.size ?? 0) > 0);

      await installer.remove('media');
      assert.equal(resolveFfmpeg(toolkits)?.variant, 'lgpl');
      assert.deepEqual(readdirSync(path.join(root, 'media')), []);
    });

    test('an update replaces the old build', async () => {
      const root = path.join(tmp, 'tk-update');
      const toolkits = store(root, false);
      const installer = new ToolkitInstaller(toolkits);
      const first = await fakeArchive('v1', '--enable-gpl');
      await installer.install('media', 'gpl', [release(first, 'gpl', '1')]);
      const second = await fakeArchive('v2', '--enable-gpl');
      await installer.install('media', 'gpl', [release(second, 'gpl', '2')]);
      assert.equal(toolkits.installed('media')?.version, '2');
      // One build folder, and the pointer.
      assert.equal(readdirSync(path.join(root, 'media')).length, 2);
    });

    test('rejects a download whose checksum doesn’t match', async () => {
      const root = path.join(tmp, 'tk-hash');
      const toolkits = store(root);
      const good = await fakeArchive('hash', '--enable-gpl');
      const installer = new ToolkitInstaller(toolkits);
      await assert.rejects(
        installer.install('media', 'gpl', [
          release({ ...good, sha256: '0'.repeat(64) }),
        ]),
        /checksum/,
      );
      assert.equal(resolveFfmpeg(toolkits)?.variant, 'lgpl');
      assert.equal(installer.state('media').state, 'error');
      assert.deepEqual(leftovers(root), []);
    });

    test('rejects a build its checks refuse', async () => {
      const root = path.join(tmp, 'tk-notgpl');
      const toolkits = store(root);
      const lgpl = await fakeArchive('notgpl', '--enable-version3');
      const installer = new ToolkitInstaller(toolkits);
      await assert.rejects(
        installer.install('media', 'gpl', [release(lgpl)]),
        /isn’t the full/,
      );
      // And the other way round: an "LGPL" release that is GPL.
      const gpl = await fakeArchive('notlgpl', '--enable-gpl');
      await assert.rejects(
        installer.install('media', 'lgpl', [release(gpl, 'lgpl')]),
        /isn’t the expected build/,
      );
      assert.equal(resolveFfmpeg(toolkits)?.variant, 'lgpl');
    });

    test('moves on when a source is gone', async () => {
      const root = path.join(tmp, 'tk-fallback');
      const toolkits = store(root);
      const good = await fakeArchive('fallback', '--enable-gpl');
      const installer = new ToolkitInstaller(toolkits);
      await installer.install('media', 'gpl', [
        release({ url: `${base}/gone.zip`, sha256: good.sha256 }),
        release(good),
      ]);
      assert.equal(resolveFfmpeg(toolkits)?.variant, 'gpl');
    });

    test('cancel leaves nothing behind', async () => {
      const root = path.join(tmp, 'tk-cancel');
      const toolkits = store(root);
      const installer = new ToolkitInstaller(toolkits);
      // The slow route, so there is time to cancel mid-download.
      const running = installer.install('media', 'gpl', [
        release({ url: `${base}/slow/big.mp4`, sha256: '0'.repeat(64) }),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 500));
      installer.cancel('media');
      await assert.rejects(running, /canceled/);
      assert.equal(installer.state('media').state, 'idle');
      assert.deepEqual(leftovers(root), []);
      assert.equal(resolveFfmpeg(toolkits)?.variant, 'lgpl');
    });

    test('a pointer outside the toolkit’s folder is ignored', async () => {
      const root = path.join(tmp, 'tk-escape');
      await fs.mkdir(path.join(root, 'media'), { recursive: true });
      await fs.writeFile(
        path.join(root, 'media', 'current.json'),
        JSON.stringify({
          variant: 'gpl',
          version: 'x',
          dir: lgplDir(),
          binaries: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' },
        }),
      );
      assert.equal(resolveFfmpeg(store(root))?.variant, 'lgpl');
      // Nor may a program's path climb out of its folder.
      await fs.mkdir(path.join(root, 'media', 'b'), { recursive: true });
      await fs.writeFile(
        path.join(root, 'media', 'current.json'),
        JSON.stringify({
          variant: 'gpl',
          version: 'x',
          dir: 'b',
          binaries: { ffmpeg: '../../../lgpl-bin/ffmpeg' },
        }),
      );
      assert.equal(store(root, false).installed('media'), null);
    });

    test('a missing toolkit is reported as missing, not as a crash', () => {
      const toolkits = store(path.join(tmp, 'tk-missing'), false);
      assert.equal(resolveFfmpeg(toolkits), null);
      assert.throws(
        () => toolkits.binary('media', 'ffmpeg'),
        (error) =>
          error instanceof ToolkitMissingError && error.toolkit === 'media',
      );
    });

    test('an older GPL install moves into the Media toolkit', async () => {
      const old = path.join(tmp, 'legacy-ffmpeg');
      const build = path.join(old, 'gpl-9.0-1');
      await fs.mkdir(build, { recursive: true });
      for (const name of ['ffmpeg', 'ffprobe']) {
        await fs.writeFile(path.join(build, name), '#!/bin/sh\n', {
          mode: 0o755,
        });
      }
      await fs.writeFile(
        path.join(old, 'current.json'),
        JSON.stringify({ variant: 'gpl', dir: 'gpl-9.0-1', version: '9.0' }),
      );
      const toolkits = store(path.join(tmp, 'tk-legacy'), false);
      migrateLegacyFfmpeg(old, toolkits);
      assert.equal(toolkits.installed('media')?.variant, 'gpl');
      assert.equal(toolkits.installed('media')?.version, '9.0');
      assert.equal(existsSync(old), false);
    });

    test('statuses show what is installed and what is offered', async () => {
      const root = path.join(tmp, 'tk-status');
      const good = await fakeArchive('status', '--enable-gpl');
      const service = new Toolkits({
        store: store(root, false),
        target: 'test-target',
        overlays: [{ media: { gpl: { 'test-target': release(good) } } }],
      });
      const media = () => service.list().find((item) => item.id === 'media')!;
      assert.equal(media().installed, null);
      assert.deepEqual(
        media().offers.map((offer) => offer.id),
        ['gpl'],
      );
      assert.equal(
        service.list().find((item) => item.id === 'pdf')?.planned,
        true,
      );
      assert.throws(() => service.assertInstalled(['media']), /Media toolkit/);
      await service.install('media', 'gpl');
      assert.equal(media().installed?.variant, 'gpl');
      assert.equal(media().updateAvailable, false);
      service.assertInstalled(['media']);
    });
  },
);

describe('storage inventory', () => {
  test('every file in the data folder is accounted for', async () => {
    const root = path.join(tmp, 'inventory');
    const data = path.join(root, 'userData');
    const write = async (relative: string, bytes: number) => {
      const file = path.join(data, relative);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, Buffer.alloc(bytes));
    };
    await write('settings.json', 10);
    await write('sessions.db', 100);
    await write('downloads/jobs.json', 20);
    await write('downloads/probes/a.info.json', 300);
    await write('downloads/jobs/x/video.part', 4000);
    await write('downloads/stray.tmp', 7);
    await write('Cache/data_1', 50);
    await write('mystery/file', 3);
    const saved = path.join(root, 'out', 'clip.mp4');
    await fs.mkdir(path.dirname(saved), { recursive: true });
    await fs.writeFile(saved, Buffer.alloc(500));
    const plist = path.join(root, 'prefs.plist');
    await fs.writeFile(plist, Buffer.alloc(5));

    const cleared: string[] = [];
    const inventory = new StorageInventory({
      userData: data,
      home: root,
      saveFolder: () => path.dirname(saved),
      savedFiles: () => [saved],
      systemFiles: [plist, path.join(root, 'missing.savedState')],
      actions: {
        'saved-files': () => void cleared.push('saved-files'),
        history: () => void cleared.push('history'),
        lookups: () => void cleared.push('lookups'),
      },
    });
    const report = await inventory.report();
    const size = (id: string) =>
      report.items.find((item) => item.id === id)?.size;
    assert.equal(size('saved-files'), 500);
    assert.equal(size('history'), 100);
    assert.equal(size('lookups'), 300);
    assert.equal(size('unfinished-downloads'), 4000);
    assert.equal(size('web-cache'), 50);
    assert.equal(size('system'), 5);
    // Unknown files, at the top or inside a known folder, are listed.
    const other = report.items.find((item) => item.id === 'other');
    assert.equal(other?.size, 10);
    assert.match(other?.description ?? '', /mystery/);
    assert.match(other?.description ?? '', /downloads\/stray\.tmp/);
    // The total is every byte written, nothing counted twice.
    assert.equal(
      report.total,
      10 + 100 + 20 + 300 + 4000 + 7 + 50 + 3 + 500 + 5,
    );
    assert.equal(report.dataFolder, '~/userData');
    // Only items with an action offer a clear.
    assert.ok(report.items.find((item) => item.id === 'history')?.clear);
    assert.equal(
      report.items.find((item) => item.id === 'settings')?.clear,
      null,
    );

    await inventory.eraseAll();
    assert.deepEqual(cleared.sort(), ['history', 'lookups']);
    await assert.rejects(inventory.clear('settings'), /can’t be cleared/);
  });
});

describe(
  'programs found on this computer',
  // The fake programs are shell scripts.
  { skip: process.platform === 'win32' },
  () => {
    /** A folder with a fake `name` that prints `answer` to --version. */
    async function fakeProgram(dir: string, name: string, answer: string) {
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, name);
      await fs.writeFile(file, `#!/bin/sh\necho '${answer}'\n`, {
        mode: 0o755,
      });
      return file;
    }

    const external = (name: string, firstDirs: string[]) =>
      new ExternalTools({
        file: path.join(tmp, name, 'external-tools.json'),
        firstDirs,
      });

    test('a Finder-opened Mac app still looks where Homebrew and pip put programs', () => {
      const dirs = searchDirs(
        'darwin',
        { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        '/Users/someone',
      );
      for (const dir of [
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/Users/someone/.local/bin',
      ]) {
        assert.ok(dirs.includes(dir), dir);
      }
      // PATH first, each folder once.
      assert.equal(dirs[0], '/usr/bin');
      assert.equal(new Set(dirs).size, dirs.length);
    });

    test('yt-dlp is found, but Download Video stays off until turned on', async () => {
      const bin = path.join(tmp, 'ext-found', 'bin');
      const ytdlp = await fakeProgram(bin, 'yt-dlp', '2026.10.26');
      const tools = external('ext-found', [bin]);
      const status = await tools.scan();
      assert.deepEqual(status.ytdlp.found, {
        path: ytdlp,
        version: '2026.10.26',
        chosen: false,
      });
      assert.equal(status.ytdlp.enabled, false);
      assert.throws(() => tools.forJob(), ExternalToolError);

      tools.setEnabled('ytdlp', true);
      // It runs with its own folder first on PATH, then the rest of where
      // programs were looked for, as a terminal would have them.
      const job = tools.forJob();
      assert.equal(job.ytdlp, ytdlp);
      assert.equal(job.pathDirs[0], bin);
      assert.ok(job.pathDirs.includes('/usr/bin'));
      // The choice is kept for the next launch.
      const again = external('ext-found', [bin]);
      await again.scan();
      assert.equal(again.status().ytdlp.enabled, true);

      // Once it is gone, nothing runs until it is looked for again; then
      // it reads as off, unless another yt-dlp (this computer's) turns up.
      await fs.rm(ytdlp);
      assert.throws(() => again.forJob(), ExternalToolError);
      const after = await again.scan();
      assert.notEqual(after.ytdlp.found?.path, ytdlp);
      assert.equal(after.ytdlp.enabled, !!after.ytdlp.found);
    });

    test('without a yt-dlp it can’t be turned on, and a wrong file isn’t taken', async () => {
      const bin = path.join(tmp, 'ext-none', 'bin');
      const notYtdlp = await fakeProgram(bin, 'something', 'hello');
      const tools = external('ext-none', [bin]);
      // Only the folder given counts; the computer's own yt-dlp, if any, is
      // not this test's business.
      const status = await tools.scan();
      if (!status.ytdlp.found) {
        assert.throws(() => tools.setEnabled('ytdlp', true));
      }
      await assert.rejects(tools.choose(notYtdlp), /doesn’t look like yt-dlp/);
      assert.equal(tools.status().ytdlp.found?.path === notYtdlp, false);
    });

    test('a yt-dlp the person chose is used before any other', async () => {
      const bin = path.join(tmp, 'ext-chosen', 'bin');
      await fakeProgram(bin, 'yt-dlp', '2026.10.26');
      const mine = await fakeProgram(
        path.join(tmp, 'ext-chosen', 'mine'),
        'my-yt-dlp',
        '2026.11.01',
      );
      const tools = external('ext-chosen', [bin]);
      const status = await tools.choose(mine);
      assert.equal(status.ytdlp.found?.path, mine);
      assert.equal(status.ytdlp.found?.chosen, true);
      const back = await tools.forgetChosen();
      assert.equal(back.ytdlp.found?.path, path.join(bin, 'yt-dlp'));
    });

    test('a yt-dlp’s age comes from its version', () => {
      const now = Date.UTC(2026, 10, 17);
      assert.equal(ytdlpAgeDays('2026.10.26', now), 22);
      assert.equal(ytdlpAgeDays('2026.11.17.233505', now), 0);
      assert.equal(ytdlpAgeDays('nightly', now), null);
    });
  },
);

describe('toolkit feed', () => {
  test('only a feed signed with the publisher’s key is trusted', async () => {
    const { generateKeyPairSync, sign } = await import('node:crypto');
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const body = Buffer.from('{"toolkits":{}}');
    const signature = sign(null, body, privateKey).toString('base64');
    assert.equal(verifyFeed(body, signature, [pem]), true);
    assert.equal(
      verifyFeed(Buffer.from('{"toolkits":1}'), signature, [pem]),
      false,
    );
    const other = generateKeyPairSync('ed25519')
      .publicKey.export({ type: 'spki', format: 'pem' })
      .toString();
    assert.equal(verifyFeed(body, signature, [other]), false);
    assert.equal(verifyFeed(body, signature, []), false);
  });

  test('any listed key is trusted, so the signing key can be rotated', async () => {
    const { generateKeyPairSync, sign } = await import('node:crypto');
    const pemOf = (key: import('node:crypto').KeyObject) =>
      key.export({ type: 'spki', format: 'pem' }).toString();
    const current = generateKeyPairSync('ed25519');
    const next = generateKeyPairSync('ed25519');
    const keys = ['not a key', pemOf(current.publicKey), pemOf(next.publicKey)];
    const body = Buffer.from('{"toolkits":{}}');
    for (const { privateKey } of [current, next]) {
      const signature = sign(null, body, privateKey).toString('base64');
      assert.equal(verifyFeed(body, signature, keys), true);
    }
  });

  test('the keys the app trusts are Ed25519 public keys, never private', async () => {
    const { createPublicKey } = await import('node:crypto');
    assert.ok(feedPublicKeys.length > 0);
    assert.equal(new Set(feedPublicKeys).size, feedPublicKeys.length);
    for (const pem of feedPublicKeys) {
      assert.doesNotMatch(pem, /PRIVATE/);
      assert.equal(createPublicKey(pem).asymmetricKeyType, 'ed25519');
    }
  });

  test('a build without the official flag is labelled and uses no Offlane servers', () => {
    // The tests run outside webpack, like any build without
    // OFFLANE_OFFICIAL_BUILD=1.
    assert.equal(officialBuild, false);
    assert.equal(displayName, `${brand.productName} (unofficial build)`);
    assert.deepEqual(brandServers, {
      updateFeedUrl: null,
      toolkitFeedUrl: null,
    });
    assert.equal(FEED, null);
  });

  test('releases that could escape their folder or use http are left out', () => {
    const good = {
      version: '2',
      host: 'example.com',
      archives: [
        { url: 'https://example.com/a.zip', sha256: 'a'.repeat(64), size: 1 },
      ],
      binaries: { ffmpeg: 'ffmpeg' },
      checks: [{ binary: 'ffmpeg', args: ['-version'] }],
    };
    const overlay = parseFeed({
      toolkits: {
        media: {
          lgpl: {
            'mac-arm64': good,
            'mac-x64': { ...good, binaries: { ffmpeg: '../../bin/sh' } },
            'win-x64': {
              ...good,
              archives: [
                { ...good.archives[0], url: 'http://example.com/a.zip' },
              ],
            },
          },
        },
        nonsense: { x: { y: good } },
      },
    });
    assert.deepEqual(Object.keys(overlay), ['media']);
    assert.deepEqual(Object.keys(overlay.media?.lgpl ?? {}), ['mac-arm64']);
  });
});

describe('tool queue', () => {
  const options = defineOptions({
    format: select('Format', ['MP4', 'MOV']),
    loop: toggle('Loop'),
    quality: quality(),
  });
  const outDir = () => path.join(tmp, 'tool-out');
  const clip = () => path.join(tmp, 'media', 'clip.mp4');
  const queue = (handlers: Record<string, ToolHandler>) =>
    new ToolQueue({
      handlers: new Map(Object.entries(handlers)),
      getFfmpeg: () => resolveFfmpeg(vendorStore(path.join(tmp, 'toolkits'))),
      getOutputDir: outDir,
    });
  /** Resolves once the job has finished, failed or been cancelled. */
  const settled = (tools: ToolQueue, id: string) =>
    new Promise<ReturnType<ToolQueue['list']>[number]>((resolve) => {
      const done = (job: { id: string; status: string }) => {
        if (job.id !== id || ['queued', 'running'].includes(job.status)) return;
        tools.off('job-updated', done);
        resolve(tools.list().find((other) => other.id === id)!);
      };
      tools.on('job-updated', done);
    });

  before(() => fs.mkdir(outDir(), { recursive: true }));

  test('an option shown only for some choices', () => {
    const options = defineOptions({
      format: select('Format', ['MP3', 'WAV']),
      bitrate: shownWhen(select('Bitrate', ['320', '128'], '128'), 'format', [
        'MP3',
      ]),
    });
    assert.ok(isShown(options, 'bitrate', { format: 'MP3' }));
    assert.ok(!isShown(options, 'bitrate', { format: 'WAV' }));
    assert.ok(isShown(options, 'format', {}));
    // Shown, the value chosen counts; hidden, the handler gets the default.
    assert.equal(
      parseValues(options, { format: 'MP3', bitrate: '320' }).bitrate,
      '320',
    );
    assert.equal(
      parseValues(options, { format: 'WAV', bitrate: '320' }).bitrate,
      '128',
    );
    // Convert Audio hides Bitrate for the lossless formats.
    for (const [format, shown] of [
      ['MP3', true],
      ['M4A', true],
      ['OGG', true],
      ['Opus', true],
      ['WAV', false],
      ['FLAC', false],
      ['AIFF', false],
      ['ALAC', false],
    ] as const) {
      assert.equal(
        isShown(convertAudioOptions, 'bitrate', { format }),
        shown,
        format,
      );
    }
  });

  test("an editor's values reach the handler, out of the bar", async () => {
    const options = defineOptions({
      fit: select('Fit', ['Fill', 'Bars']),
      left: editorValue('Left'),
      width: editorValue('Width', 1920, { min: 16, max: 4096 }),
      // Only applies while Fit is Fill.
      x: shownWhen(editorValue('X', 50), 'fit', ['Fill']),
    });
    const values = { fit: 'Fill', left: 0, width: 1920, x: 50 };
    // Never in the bar or the summary, whatever the choices.
    assert.ok(inBar(options, 'fit', values));
    for (const key of ['left', 'width', 'x']) {
      assert.ok(!inBar(options, key, values), key);
    }
    // Kept although not in the bar: rounded to whole pixels, within range.
    assert.deepEqual(
      parseValues(options, { fit: 'Fill', left: 320.4, width: 640, x: 12 }),
      { fit: 'Fill', left: 320, width: 640, x: 12 },
    );
    assert.deepEqual(
      parseValues(options, { left: -5, width: 99999, x: 9000 }),
      { fit: 'Fill', left: 0, width: 4096, x: 8192 },
    );
    // Not a number: its default.
    assert.deepEqual(
      parseValues(options, { left: '320', width: Number.NaN, x: null }),
      { fit: 'Fill', left: 0, width: 1920, x: 50 },
    );
    // Its condition still holds: under Bars, X is its default.
    assert.equal(parseValues(options, { fit: 'Bars', x: 12 }).x, 50);

    // A run hands them to the handler as they were set.
    const seen: unknown[] = [];
    const tools = queue({
      edit: { options, run: async ({ values }) => void seen.push(values) },
    });
    const [job] = tools.run('edit', {
      files: [clip()],
      links: [],
      values: { fit: 'Fill', left: 320, width: 640, x: 12 },
    });
    await settled(tools, job.id);
    assert.deepEqual(seen, [{ fit: 'Fill', left: 320, width: 640, x: 12 }]);
  });

  test('a file option reaches the handler as a checked path', async () => {
    const options = defineOptions({
      mode: select('Mode', ['With File', 'Without']),
      audio: shownWhen(file('Audio', 'audio/*'), 'mode', ['With File']),
    });
    const seen: unknown[] = [];
    const tools = queue({
      attach: {
        options,
        run: async ({ values }) => void seen.push(values.audio),
      },
    });
    const audio = path.join(tmp, 'media', 'clip.mp4');
    const run = async (
      values: Record<string, unknown>,
      attachments?: Record<string, string>,
    ) => {
      const [job] = tools.run('attach', {
        files: [clip()],
        links: [],
        values,
        attachments,
      });
      return settled(tools, job.id);
    };
    // The path sent with it, not the name the page shows.
    await run({ mode: 'With File', audio: 'clip.mp4' }, { audio });
    // Nothing sent: empty, whatever the page put in the values.
    await run({ mode: 'With File', audio: '/etc/passwd' });
    // A hidden file option is empty even if a file came with it.
    await run({ mode: 'Without' }, { audio });
    assert.deepEqual(seen, [audio, '', '']);
    // A file that isn't there starts nothing.
    assert.throws(
      () =>
        tools.run('attach', {
          files: [clip()],
          links: [],
          values: { mode: 'With File' },
          attachments: { audio: path.join(tmp, 'missing.mp3') },
        }),
      /Can't read missing\.mp3/,
    );
  });

  test('a tool that combines its inputs gets them in one job, in order', async () => {
    const seen: string[][] = [];
    const tools = queue({
      join: {
        options: {},
        combines: true,
        run: async ({ input, inputs, outputPath }) => {
          seen.push(inputs);
          assert.equal(input, inputs[0]);
          await fs.writeFile(outputPath('-joined', 'txt'), inputs.join('\n'));
        },
      },
      each: { options: {}, run: async ({ inputs }) => void seen.push(inputs) },
    });
    const second = path.join(tmp, 'media', 'big.mp4');
    const jobs = tools.run('join', {
      files: [second, clip()],
      links: [],
      values: {},
    });
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].input, 'big.mp4 and 1 more');
    assert.equal(
      jobs[0].inputSize,
      statSync(second).size + statSync(clip()).size,
    );
    const done = await settled(tools, jobs[0].id);
    assert.equal(done.status, 'done', done.error ?? '');
    // Named after the first input.
    assert.deepEqual(done.outputs, ['big-joined.txt']);
    assert.deepEqual(seen, [[second, clip()]]);
    // The other tests here expect the output folder as they left it.
    rmSync(path.join(outDir(), 'big-joined.txt'));
    // Any other tool: one job per input, each with its own.
    seen.length = 0;
    const each = tools.run('each', {
      files: [second, clip()],
      links: [],
      values: {},
    });
    assert.equal(each.length, 2);
    await Promise.all(each.map((job) => settled(tools, job.id)));
    assert.deepEqual(
      seen.sort((a, b) => a[0].localeCompare(b[0])),
      [[second], [clip()]],
    );
  });

  test('finished runs are still listed after a restart', async () => {
    const file = path.join(tmp, 'tool-runs', 'jobs.json');
    const handlers = {
      make: {
        options,
        run: async (context: {
          outputPath: (s: string, e: string) => string;
        }) => {
          await fs.writeFile(context.outputPath('-made', 'txt'), 'made');
        },
      },
      failing: {
        options,
        run: async () => {
          throw new Error('boom');
        },
      },
    } as unknown as Record<string, ToolHandler>;
    const open = () =>
      new ToolQueue({
        handlers: new Map(Object.entries(handlers)),
        getFfmpeg: () => null,
        getOutputDir: outDir,
        file,
      });

    const first = open();
    const [made] = first.run('make', {
      files: [clip()],
      links: [],
      values: {},
    });
    const [failed] = first.run('failing', {
      files: [clip()],
      links: [],
      values: {},
    });
    // Both waited on before either can finish unheard.
    const [madeDone, failedDone] = await Promise.all([
      settled(first, made.id),
      settled(first, failed.id),
    ]);
    assert.equal(madeDone.status, 'done', madeDone.error ?? '');
    assert.equal(failedDone.status, 'failed');

    // As after the app restarts: the same runs, with their outputs.
    const second = open();
    const listed = second.list();
    assert.deepEqual(
      listed.map((job) => [job.id, job.status]).sort(),
      [
        [made.id, 'done'],
        [failed.id, 'failed'],
      ].sort(),
    );
    const output = path.join(outDir(), 'clip-made.txt');
    assert.deepEqual(second.outputsOf(made.id), [output]);
    // What it was made from, for its card's picture.
    assert.equal(second.inputOf(output), clip());
    assert.equal(second.inputOf(path.join(outDir(), 'unknown.txt')), undefined);

    // A finished run whose file has gone is no longer listed.
    rmSync(output);
    assert.deepEqual(
      open()
        .list()
        .map((job) => job.id),
      [failed.id],
    );
    // Cleared, nothing is listed after the next restart either.
    open().clearFinished();
    assert.deepEqual(open().list(), []);
  });

  test('values are checked against the options', async () => {
    let seen: unknown;
    const tools = queue({
      echo: { options, run: async ({ values }) => void (seen = values) },
    });
    const [job] = tools.run('echo', {
      files: [clip()],
      links: [],
      values: { format: 'AVI', loop: 'yes', quality: 55, extra: 1 },
    });
    await settled(tools, job.id);
    assert.deepEqual(seen, { format: 'MP4', loop: false, quality: 55 });
  });

  test('bad inputs start nothing', () => {
    const tools = queue({ echo: { options, run: async () => {} } });
    const run =
      (toolId: string, files: string[], links: string[] = []) =>
      () =>
        tools.run(toolId, { files, links, values: {} });
    assert.throws(run('missing', [clip()]), /isn't connected/);
    assert.throws(run('echo', ['media/clip.mp4']), /Can't read/);
    assert.throws(run('echo', [], ['https://example.com/a.mp4']), /not links/);
    assert.throws(run('echo', []), /Nothing to work on/);
    assert.deepEqual(tools.list(), []);
  });

  test('a tool whose toolkit is missing starts nothing', () => {
    const empty = new ToolkitStore(path.join(tmp, 'queue-toolkits'));
    const tools = new ToolQueue({
      handlers: new Map([['echo', { options, run: async () => {} }]]),
      getFfmpeg: () => resolveFfmpeg(empty),
      requirements: new Map([['echo', ['media']]]),
      assertToolkits: (ids) => {
        const missing = ids.find((id) => !empty.installed(id));
        if (missing) throw new ToolkitMissingError(missing);
      },
      getOutputDir: outDir,
    });
    assert.throws(
      () => tools.run('echo', { files: [clip()], links: [], values: {} }),
      (error) =>
        error instanceof ToolkitMissingError && error.toolkit === 'media',
    );
    assert.deepEqual(tools.list(), []);
  });

  test('a failed or cancelled job leaves no output behind', async () => {
    const tools = queue({
      failing: {
        options,
        run: async (context) => {
          await fs.writeFile(context.outputPath('-failed', 'txt'), 'partial');
          throw new Error('boom');
        },
      },
      slow: {
        options,
        run: async (context) => {
          await fs.writeFile(context.outputPath('-slow', 'txt'), 'partial');
          await new Promise((resolve) =>
            context.signal.addEventListener('abort', resolve),
          );
        },
      },
    });
    const [failing] = tools.run('failing', {
      files: [clip()],
      links: [],
      values: {},
    });
    const failed = await settled(tools, failing.id);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error, 'boom');

    const [slow] = tools.run('slow', {
      files: [clip()],
      links: [],
      values: {},
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(existsSync(path.join(outDir(), 'clip-slow.txt')));
    tools.cancel(slow.id);
    assert.equal((await settled(tools, slow.id)).status, 'cancelled');
    assert.deepEqual(readdirSync(outDir()), []);
  });

  test(
    'Compress Video writes a smaller H.264 MP4',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const tools = queue({ 'compress-video': compressVideo });
      const [job] = tools.run('compress-video', {
        files: [clip()],
        links: [],
        values: { quality: 50 },
      });
      const done = await settled(tools, job.id);
      assert.equal(done.status, 'done', done.error ?? '');
      assert.deepEqual(done.outputs, ['clip-compressed.mp4']);
      const output = path.join(outDir(), 'clip-compressed.mp4');
      const probe = spawnSync(path.join(bundledBinDir, 'ffprobe'), [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=codec_name',
        '-of',
        'csv=p=0',
        output,
      ]);
      assert.equal(probe.stdout.toString().trim(), 'h264');
      assert.ok(statSync(output).size < statSync(clip()).size);
    },
  );

  test(
    'Mute Video drops the sound, and the subtitles only if asked',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'mute');
      await fs.mkdir(dir, { recursive: true });
      const loud = path.join(dir, 'loud.mov');
      const silent = path.join(dir, 'silent.mp4');
      const srt = path.join(dir, 'captions.srt');
      await fs.writeFile(srt, '1\n00:00:00,000 --> 00:00:02,000\nHello\n');
      // Video, sound and a subtitle track.
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=4:size=320x240:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=4',
        '-i',
        srt,
        '-map',
        '0',
        '-map',
        '1',
        '-map',
        '2',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-c:s',
        'mov_text',
        '-shortest',
        loud,
      ]);
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=4:size=320x240:rate=25',
        '-c:v',
        'mpeg4',
        silent,
      ]);
      /** Each stream as `codec_type,codec_name`, and the length. */
      const streamsOf = (file: string) => {
        const lines = spawnSync(vendorFfprobe, [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_type,codec_name:format=duration',
          '-of',
          'csv=p=0',
          file,
        ])
          .stdout.toString()
          .trim()
          .split('\n');
        return {
          streams: lines.slice(0, -1).map((line) => line.trim()),
          duration: Number(lines.at(-1)),
        };
      };

      const tools = queue({ 'mute-video': muteVideo });
      const jobs = tools.run('mute-video', {
        files: [loud, silent],
        links: [],
        values: {},
      });
      const [fromLoud, fromSilent] = await Promise.all(
        jobs.map((job) => settled(tools, job.id)),
      );

      // The same kind of file, with the video and the subtitles: by
      // default only the sound goes.
      assert.equal(fromLoud.status, 'done', fromLoud.error ?? '');
      assert.deepEqual(fromLoud.outputs, ['loud-muted.mov']);
      assert.equal(fromLoud.note, undefined);
      const muted = streamsOf(path.join(outDir(), 'loud-muted.mov'));
      assert.deepEqual(muted.streams, ['mpeg4,video', 'mov_text,subtitle']);
      assert.ok(
        Math.abs(muted.duration - streamsOf(loud).duration) < 0.1,
        String(muted.duration),
      );

      // Nothing to take out still succeeds, and says so.
      assert.equal(fromSilent.status, 'done', fromSilent.error ?? '');
      assert.deepEqual(fromSilent.outputs, ['silent-muted.mp4']);
      assert.equal(fromSilent.note, 'This video had no sound.');
      assert.deepEqual(
        streamsOf(path.join(outDir(), 'silent-muted.mp4')).streams,
        ['mpeg4,video'],
      );

      // With Remove Subtitles, only the video is left.
      const [bare] = tools.run('mute-video', {
        files: [loud],
        links: [],
        values: { removeSubtitles: true },
      });
      const fromBare = await settled(tools, bare.id);
      assert.equal(fromBare.status, 'done', fromBare.error ?? '');
      assert.deepEqual(fromBare.outputs, ['loud-muted (2).mov']);
      assert.deepEqual(
        streamsOf(path.join(outDir(), 'loud-muted (2).mov')).streams,
        ['mpeg4,video'],
      );

      // The other tests here expect the output folder as they left it.
      for (const name of [
        ...fromLoud.outputs,
        ...fromSilent.outputs,
        ...fromBare.outputs,
      ]) {
        rmSync(path.join(outDir(), name));
      }
    },
  );

  test(
    'Trim Video keeps the part asked for, cut on the frame',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'trim');
      await fs.mkdir(dir, { recursive: true });
      const clip = path.join(dir, 'talk.mov');
      // Four seconds of video and sound.
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=4:size=320x240:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=4',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-shortest',
        clip,
      ]);
      /** Each stream's `codec_name,codec_type`, and the length. */
      const streamsOf = (file: string) => {
        const lines = spawnSync(vendorFfprobe, [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_type,codec_name:format=duration',
          '-of',
          'csv=p=0',
          file,
        ])
          .stdout.toString()
          .trim()
          .split('\n');
        return {
          streams: lines.slice(0, -1).map((line) => line.trim()),
          duration: Number(lines.at(-1)),
        };
      };
      const tools = queue({ 'trim-video': trimVideo });
      const trim = async (values: { start: number; end: number }) => {
        const [job] = tools.run('trim-video', {
          files: [clip],
          links: [],
          values,
        });
        return settled(tools, job.id);
      };

      // 1 s to 2.5 s: an MP4 of H.264 and AAC, 1.5 s long.
      const middle = await trim({ start: 1, end: 2.5 });
      assert.equal(middle.status, 'done', middle.error ?? '');
      assert.deepEqual(middle.outputs, ['talk-trimmed.mp4']);
      assert.equal(middle.note, undefined);
      const cut = streamsOf(path.join(outDir(), 'talk-trimmed.mp4'));
      assert.deepEqual(cut.streams, ['h264,video', 'aac,audio']);
      assert.ok(Math.abs(cut.duration - 1.5) < 0.1, String(cut.duration));

      // An End past the video's end keeps the rest, and says so.
      const rest = await trim({ start: 3, end: 30 });
      assert.equal(rest.status, 'done', rest.error ?? '');
      assert.match(rest.note ?? '', /past the end of the video/);
      const tail = streamsOf(path.join(outDir(), rest.outputs[0]));
      assert.ok(Math.abs(tail.duration - 1) < 0.1, String(tail.duration));

      // A Start past the end, or an End before Start, fails with why.
      const late = await trim({ start: 9, end: 12 });
      assert.equal(late.status, 'failed');
      assert.match(late.error ?? '', /Start is after the end of the file/);
      const backwards = await trim({ start: 2, end: 1 });
      assert.equal(backwards.status, 'failed');
      assert.match(backwards.error ?? '', /End must be after Start/);

      // The other tests here expect the output folder as they left it.
      for (const name of [...middle.outputs, ...rest.outputs]) {
        rmSync(path.join(outDir(), name));
      }
    },
  );

  test(
    'Trim Audio keeps the part asked for, in the format it came in',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'trim-audio');
      await fs.mkdir(dir, { recursive: true });
      const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=4'];
      const cover = path.join(dir, 'cover.jpg');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=64x64',
        '-frames:v',
        '1',
        cover,
      ]);
      // An MP3 at 128 kbps with a title and cover art.
      const song = path.join(dir, 'song.mp3');
      ffmpegOk([
        ...tone,
        '-i',
        cover,
        '-map',
        '0:a',
        '-map',
        '1:v',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        '-c:v',
        'mjpeg',
        '-disposition:v',
        'attached_pic',
        '-metadata',
        'title=Song',
        song,
      ]);
      // A 24-bit WAV at 96 kHz, a FLAC, an Opus in OGG and a WMA.
      const wav = path.join(dir, 'master.wav');
      ffmpegOk([...tone, '-ar', '96000', '-c:a', 'pcm_s24le', wav]);
      const flac = path.join(dir, 'take.flac');
      ffmpegOk([...tone, '-metadata', 'title=Take', flac]);
      const ogg = path.join(dir, 'voice.ogg');
      ffmpegOk([...tone, '-c:a', 'libopus', '-metadata', 'title=Voice', ogg]);
      const wma = path.join(dir, 'old.wma');
      ffmpegOk([...tone, '-c:a', 'wmav2', wma]);

      const probe = (file: string) =>
        JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'format=duration,bit_rate:format_tags=title:stream=codec_type,codec_name,sample_rate:stream_tags=title:stream_disposition=attached_pic',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as {
          format: {
            duration: string;
            bit_rate: string;
            tags?: { title?: string };
          };
          streams: {
            codec_type: string;
            codec_name: string;
            sample_rate?: string;
            tags?: { title?: string };
            disposition?: { attached_pic?: number };
          }[];
        };

      const tools = queue({ 'trim-audio': trimAudio });
      const made: string[] = [];
      const trim = async (
        file: string,
        values: { start: number; end: number },
      ) => {
        const [job] = tools.run('trim-audio', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        const out = done.outputs[0] ? path.join(outDir(), done.outputs[0]) : '';
        return { ...done, out, probe: out ? probe(out) : null };
      };
      const near = (actual: string | undefined, expected: number) =>
        assert.ok(
          Math.abs(Number(actual) - expected) < 0.06,
          `${actual} is not ${expected}`,
        );

      // 1 s to 2.5 s of the MP3: still an MP3 near 128 kbps, its title and
      // cover art kept, 1.5 s long.
      const mp3 = await trim(song, { start: 1, end: 2.5 });
      assert.equal(mp3.status, 'done', mp3.error ?? '');
      assert.deepEqual(mp3.outputs, ['song-trimmed.mp3']);
      assert.equal(mp3.note, undefined);
      near(mp3.probe!.format.duration, 1.5);
      assert.equal(mp3.probe!.format.tags?.title, 'Song');
      assert.deepEqual(
        mp3.probe!.streams.map((s) => [
          s.codec_name,
          s.disposition?.attached_pic,
        ]),
        [
          ['mp3', 0],
          ['mjpeg', 1],
        ],
      );
      const kbps = Number(mp3.probe!.format.bit_rate) / 1000;
      assert.ok(kbps > 100 && kbps < 170, String(kbps));

      // The 24-bit 96 kHz WAV stays one.
      const master = await trim(wav, { start: 0.5, end: 1 });
      assert.equal(master.status, 'done', master.error ?? '');
      assert.deepEqual(master.outputs, ['master-trimmed.wav']);
      near(master.probe!.format.duration, 0.5);
      assert.deepEqual(
        [
          master.probe!.streams[0].codec_name,
          master.probe!.streams[0].sample_rate,
        ],
        ['pcm_s24le', '96000'],
      );

      // FLAC stays FLAC, with its title.
      const take = await trim(flac, { start: 2, end: 3.25 });
      assert.equal(take.status, 'done', take.error ?? '');
      assert.deepEqual(take.outputs, ['take-trimmed.flac']);
      near(take.probe!.format.duration, 1.25);
      assert.equal(take.probe!.streams[0].codec_name, 'flac');
      assert.equal(take.probe!.format.tags?.title, 'Take');

      // Opus in OGG stays Opus, its title on the sound as Ogg keeps it.
      const voice = await trim(ogg, { start: 1, end: 3 });
      assert.equal(voice.status, 'done', voice.error ?? '');
      assert.deepEqual(voice.outputs, ['voice-trimmed.ogg']);
      near(voice.probe!.format.duration, 2);
      assert.equal(voice.probe!.streams[0].codec_name, 'opus');
      assert.equal(voice.probe!.streams[0].tags?.title, 'Voice');

      // WMA, which Offlane can't make, comes out as M4A, and says so; End
      // past the end keeps the rest, and says so too.
      const old = await trim(wma, { start: 3, end: 30 });
      assert.equal(old.status, 'done', old.error ?? '');
      assert.deepEqual(old.outputs, ['old-trimmed.m4a']);
      assert.equal(old.probe!.streams[0].codec_name, 'aac');
      assert.ok(Math.abs(Number(old.probe!.format.duration) - 1) < 0.1);
      assert.match(old.note ?? '', /past the end of the file/);
      assert.match(old.note ?? '', /Saved as M4A/);

      // A Start past the end, or an End before Start, fails with why.
      const late = await trim(song, { start: 9, end: 12 });
      assert.equal(late.status, 'failed');
      assert.match(late.error ?? '', /Start is after the end of the file/);
      const backwards = await trim(song, { start: 2, end: 1 });
      assert.equal(backwards.status, 'failed');
      assert.match(backwards.error ?? '', /End must be after Start/);

      // The other tests here expect the output folder as they left it.
      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );

  test('Resize Video fits a video inside a size, keeping its shape', () => {
    assert.deepEqual(parseSize('1920 × 1080'), { width: 1920, height: 1080 });
    assert.deepEqual(parseSize('640x360'), { width: 640, height: 360 });
    assert.equal(parseSize('Custom'), null);
    assert.equal(parseSize('0 × 10'), null);
    const fit = (w: number, h: number, box: string) =>
      fitInside({ width: w, height: h }, parseSize(box)!);
    // The same shape: exactly the preset, either way.
    assert.deepEqual(fit(1920, 1080, '1280 × 720'), {
      width: 1280,
      height: 720,
    });
    assert.deepEqual(fit(1280, 720, '3840 × 2160'), {
      width: 3840,
      height: 2160,
    });
    // Portrait and 4:3 fit by their height; nothing is ever odd.
    assert.deepEqual(fit(1080, 1920, '1920 × 1080'), {
      width: 608,
      height: 1080,
    });
    assert.deepEqual(fit(1440, 1080, '1920 × 1080'), {
      width: 1440,
      height: 1080,
    });
    assert.deepEqual(fit(1080, 1920, '854 × 480'), { width: 270, height: 480 });
    // One side typed, the other follows in the video's shape.
    const phone = { width: 1080, height: 1920 };
    assert.deepEqual(atWidth(phone, 720), { width: 720, height: 1280 });
    assert.deepEqual(atHeight(phone, 1001), { width: 564, height: 1002 });
    // Kept within what H.264 takes, still in shape.
    assert.deepEqual(withinLimits(phone, { width: 3000, height: 5334 }), {
      width: 2304,
      height: maxSide,
    });
    assert.deepEqual(
      withinLimits({ width: 1920, height: 1080 }, { width: 8, height: 4 }),
      { width: 28, height: 16 },
    );
  });

  test(
    'Resize Video scales to the size shown, upright and in shape',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'resize');
      await fs.mkdir(dir, { recursive: true });
      /** A two-second test clip, with sound unless `silent`. */
      const make = (name: string, size: string, silent = false) => {
        const file = path.join(dir, name);
        ffmpegOk([
          '-f',
          'lavfi',
          '-i',
          `testsrc=duration=2:size=${size}:rate=25`,
          ...(silent
            ? []
            : ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2']),
          '-c:v',
          'mpeg4',
          ...(silent ? [] : ['-c:a', 'aac', '-shortest']),
          file,
        ]);
        return file;
      };
      const wide = make('wide.mp4', '1280x720');
      const tall = make('tall.mp4', '720x1280');
      const quiet = make('quiet.mp4', '640x480', true);
      // Stored 1280×720 with a phone's 90° tag: seen as 720×1280.
      const turned = path.join(dir, 'turned.mp4');
      ffmpegOk(['-display_rotation', '90', '-i', wide, '-c', 'copy', turned]);
      const sound = path.join(dir, 'sound.m4a');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:a',
        'aac',
        sound,
      ]);

      /** The output's video size and rotation tag, and its streams. */
      const shapeOf = (file: string) => {
        const probed = JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'stream=codec_type,codec_name,width,height:stream_side_data=rotation',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as {
          streams: {
            codec_type: string;
            codec_name: string;
            width?: number;
            height?: number;
            side_data_list?: { rotation?: number }[];
          }[];
        };
        const video = probed.streams.find((s) => s.codec_type === 'video');
        return {
          size: video ? `${video.width}x${video.height}` : null,
          rotation: video?.side_data_list?.[0]?.rotation ?? 0,
          streams: probed.streams.map((s) => `${s.codec_name},${s.codec_type}`),
        };
      };
      const tools = queue({ 'resize-video': resizeVideo });
      const made: string[] = [];
      const resize = async (
        file: string,
        values: { size: string; width?: number; height?: number },
      ) => {
        const [job] = tools.run('resize-video', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        return done;
      };

      // Down to a preset of the same shape: exactly it, H.264 and AAC.
      const down = await resize(wide, { size: '640 × 360' });
      assert.equal(down.status, 'done', down.error ?? '');
      assert.deepEqual(down.outputs, ['wide-resized.mp4']);
      assert.equal(down.note, undefined);
      const small = shapeOf(path.join(outDir(), 'wide-resized.mp4'));
      assert.equal(small.size, '640x360');
      assert.deepEqual(small.streams, ['h264,video', 'aac,audio']);

      // Portrait inside a landscape preset: fitted by its height.
      const tallDone = await resize(tall, { size: '854 × 480' });
      assert.equal(tallDone.status, 'done', tallDone.error ?? '');
      assert.equal(
        shapeOf(path.join(outDir(), tallDone.outputs[0])).size,
        '270x480',
      );

      // A phone's sideways video comes out upright, with no tag left.
      const upright = await resize(turned, { size: '640 × 360' });
      assert.equal(upright.status, 'done', upright.error ?? '');
      const uprightShape = shapeOf(path.join(outDir(), upright.outputs[0]));
      assert.equal(uprightShape.size, '202x360');
      assert.equal(uprightShape.rotation, 0);

      // Custom, bigger than the video: upscaled, and said so.
      const up = await resize(quiet, {
        size: 'Custom',
        width: 960,
        height: 720,
      });
      assert.equal(up.status, 'done', up.error ?? '');
      assert.match(up.note ?? '', /Upscaled from 640 × 480/);
      const big = shapeOf(path.join(outDir(), up.outputs[0]));
      assert.equal(big.size, '960x720');
      // No sound in, none out.
      assert.deepEqual(big.streams, ['h264,video']);

      // Already that size: kept, and said so.
      const same = await resize(wide, {
        size: 'Custom',
        width: 1280,
        height: 720,
      });
      assert.equal(same.status, 'done', same.error ?? '');
      assert.match(same.note ?? '', /already 1280 × 720/);

      // Sizes it can't make, and a file with no video, fail with why.
      const tiny = await resize(wide, { size: 'Custom', width: 8, height: 4 });
      assert.equal(tiny.status, 'failed');
      assert.match(tiny.error ?? '', /at least 16 px/);
      const huge = await resize(wide, {
        size: 'Custom',
        width: 8000,
        height: 4500,
      });
      assert.equal(huge.status, 'failed');
      assert.match(huge.error ?? '', /at most 4096 px/);
      const noVideo = await resize(sound, { size: '640 × 360' });
      assert.equal(noVideo.status, 'failed');
      assert.match(noVideo.error ?? '', /no video to resize/);

      // The other tests here expect the output folder as they left it.
      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );

  test(
    'Rotate Video turns and flips the picture as it is seen',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'rotate');
      await fs.mkdir(dir, { recursive: true });
      // 64×32, blue with its top-left quarter red, so where the red goes
      // shows which way it was turned.
      const marked = path.join(dir, 'marked.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=64x32:d=1:r=25,drawbox=x=0:y=0:w=32:h=16:c=red:t=fill',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:v',
        'mpeg4',
        '-q:v',
        '2',
        '-c:a',
        'aac',
        '-shortest',
        marked,
      ]);
      // The same, stored with a phone's 90° tag: seen as 32×64.
      const turned = path.join(dir, 'turned.mp4');
      ffmpegOk(['-display_rotation', '90', '-i', marked, '-c', 'copy', turned]);
      const sound = path.join(dir, 'sound.m4a');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:a',
        'aac',
        sound,
      ]);

      /** The output's size, rotation tag, streams, and which corner is red
       *  (its first frame, as it is seen). */
      const look = (file: string) => {
        const probed = JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'stream=codec_type,codec_name,width,height:stream_side_data=rotation',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as {
          streams: {
            codec_type: string;
            codec_name: string;
            width?: number;
            height?: number;
            side_data_list?: { rotation?: number }[];
          }[];
        };
        const video = probed.streams.find((s) => s.codec_type === 'video');
        const pixels = ffmpegOk([
          '-i',
          file,
          '-frames:v',
          '1',
          '-vf',
          // In RGB first: shrunk in 4:2:0, the colours bleed together.
          'format=rgb24,scale=2:2:flags=area',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ]);
        const corners = [
          'top left',
          'top right',
          'bottom left',
          'bottom right',
        ];
        const red = corners.filter((_, i) => pixels[i * 3] > pixels[i * 3 + 2]);
        return {
          size: video ? `${video.width}x${video.height}` : null,
          rotation: video?.side_data_list?.[0]?.rotation ?? 0,
          streams: probed.streams.map((s) => `${s.codec_name},${s.codec_type}`),
          red: red.join(', '),
        };
      };

      const tools = queue({ 'rotate-video': rotateVideo });
      const made: string[] = [];
      const rotate = async (
        file: string,
        values: { rotate: string; flipHorizontally: boolean },
      ) => {
        const [job] = tools.run('rotate-video', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        return {
          ...done,
          look: done.outputs[0]
            ? look(path.join(outDir(), done.outputs[0]))
            : null,
        };
      };

      assert.equal(look(marked).red, 'top left');

      // 90° Right: the top left goes to the top right; H.264 and AAC.
      const right = await rotate(marked, {
        rotate: '90° Right',
        flipHorizontally: false,
      });
      assert.equal(right.status, 'done', right.error ?? '');
      assert.deepEqual(right.outputs, ['marked-rotated.mp4']);
      assert.deepEqual(right.look, {
        size: '32x64',
        rotation: 0,
        streams: ['h264,video', 'aac,audio'],
        red: 'top right',
      });

      const cases: [string, boolean, string, string][] = [
        ['90° Left', false, '32x64', 'bottom left'],
        ['180°', false, '64x32', 'bottom right'],
        ['None', true, '64x32', 'top right'],
        // Turned right, then mirrored: back to the left.
        ['90° Right', true, '32x64', 'top left'],
      ];
      for (const [turn, flip, size, red] of cases) {
        const done = await rotate(marked, {
          rotate: turn,
          flipHorizontally: flip,
        });
        assert.equal(done.status, 'done', done.error ?? '');
        assert.equal(done.look?.size, size, `${turn}, flip ${flip}`);
        assert.equal(done.look?.red, red, `${turn}, flip ${flip}`);
      }

      // A phone's sideways video is turned from how it plays (its 90° tag
      // turns it left, so red at the bottom left), and comes out with no
      // tag for a player to ignore.
      assert.equal(look(turned).red, 'bottom left');
      const upright = await rotate(turned, {
        rotate: '90° Right',
        flipHorizontally: false,
      });
      assert.equal(upright.status, 'done', upright.error ?? '');
      assert.equal(upright.look?.size, '64x32');
      assert.equal(upright.look?.rotation, 0);
      assert.equal(upright.look?.red, 'top left');

      // Nothing to do, or no video, fails with why.
      const nothing = await rotate(marked, {
        rotate: 'None',
        flipHorizontally: false,
      });
      assert.equal(nothing.status, 'failed');
      assert.match(nothing.error ?? '', /Nothing to change/);
      const noVideo = await rotate(sound, {
        rotate: '90° Right',
        flipHorizontally: false,
      });
      assert.equal(noVideo.status, 'failed');
      assert.match(noVideo.error ?? '', /no video to rotate/);

      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );

  test('Change Aspect Ratio works out the new shape', () => {
    const wide = { width: 1920, height: 1080 };
    const tall = { width: 1080, height: 1920 };
    assert.deepEqual(parseRatio('9:16 Vertical'), { width: 9, height: 16 });
    assert.equal(parseRatio('Custom'), null);
    // Fit: the shape at the video's long side, the video scaled into it.
    assert.deepEqual(fitFrame(wide, { width: 9, height: 16 }), tall);
    assert.deepEqual(fitFrame(tall, { width: 1, height: 1 }), {
      width: 1920,
      height: 1920,
    });
    const bars = aspectPlan(wide, { width: 9, height: 16 }, 'Fit with Bars');
    assert.deepEqual(bars.output, tall);
    assert.deepEqual(bars.picture, { width: 1080, height: 608, x: 0, y: 656 });
    assert.equal(barsOf(bars), 'bars above and below');
    assert.equal(bars.upscale, false);
    // Past 4096 comes down to it.
    assert.deepEqual(
      aspectPlan(
        { width: 7680, height: 4320 },
        { width: 16, height: 9 },
        'Fit with Bars',
      ).output,
      { width: 4096, height: 2304 },
    );
    // Fill: the largest part of the shape, unscaled, centred by default.
    assert.deepEqual(largestPart(wide, { width: 9, height: 16 }), {
      width: 608,
      height: 1080,
    });
    assert.deepEqual(largestPart(wide, { width: 4, height: 5 }), {
      width: 864,
      height: 1080,
    });
    const fill = aspectPlan(wide, { width: 9, height: 16 }, 'Fill and Crop');
    assert.deepEqual(fill.output, { width: 608, height: 1080 });
    assert.deepEqual(fill.part, { width: 608, height: 1080, x: 656, y: 0 });
    assert.equal(fill.upscale, false);
    // Where it was put, on even pixels, kept inside the picture.
    const at = (x: number, y: number) =>
      aspectPlan(tall, { width: 1, height: 1 }, 'Fill and Crop', { x, y }).part;
    assert.deepEqual(at(-1, -1), { width: 1080, height: 1080, x: 0, y: 420 });
    assert.deepEqual(at(0, 101), { width: 1080, height: 1080, x: 0, y: 100 });
    assert.deepEqual(at(500, 5000), {
      width: 1080,
      height: 1080,
      x: 0,
      y: 840,
    });
    // Custom: exactly the size typed, the video scaled to it.
    const custom = aspectPlan(
      wide,
      { width: 1080, height: 1920 },
      'Fill and Crop',
      {
        size: { width: 1080, height: 1920 },
      },
    );
    assert.deepEqual(custom.output, tall);
    assert.equal(custom.upscale, true);
    // Already that shape.
    assert.equal(
      aspectPlan(wide, { width: 16, height: 9 }, 'Fit with Bars').same,
      true,
    );
    assert.equal(
      barsOf(aspectPlan(wide, { width: 16, height: 9 }, 'Fit with Bars')),
      'no bars',
    );
  });

  test(
    'Change Aspect Ratio reshapes a video with bars or a crop',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'aspect');
      await fs.mkdir(dir, { recursive: true });
      // 1280×720, green with a red left edge and a blue right edge, so
      // what is kept shows where a crop was.
      const edged = (name: string, size: string, silent = false) => {
        const [w] = size.split('x').map(Number);
        const file = path.join(dir, name);
        ffmpegOk([
          '-f',
          'lavfi',
          '-i',
          `color=c=green:s=${size}:d=1:r=25,drawbox=x=0:y=0:w=${w / 8}:h=ih:c=red:t=fill,drawbox=x=${w - w / 8}:y=0:w=${w / 8}:h=ih:c=blue:t=fill`,
          ...(silent
            ? []
            : ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1']),
          '-c:v',
          'mpeg4',
          '-q:v',
          '2',
          ...(silent ? [] : ['-c:a', 'aac', '-shortest']),
          file,
        ]);
        return file;
      };
      const wide = edged('wide.mp4', '1280x720');
      const tall = edged('tall.mp4', '720x1280', true);
      const turned = path.join(dir, 'turned.mp4');
      ffmpegOk(['-display_rotation', '90', '-i', wide, '-c', 'copy', turned]);
      const sound = path.join(dir, 'sound.m4a');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:a',
        'aac',
        sound,
      ]);

      /** Its size, rotation tag and streams, and the colour of its first
       *  frame in a `grid` (columns x rows), left to right, top down. */
      const look = (file: string, grid = '3x1') => {
        const probed = JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'stream=codec_type,codec_name,width,height:stream_side_data=rotation',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as {
          streams: {
            codec_type: string;
            codec_name: string;
            width?: number;
            height?: number;
            side_data_list?: { rotation?: number }[];
          }[];
        };
        const video = probed.streams.find((s) => s.codec_type === 'video');
        const pixels = ffmpegOk([
          '-i',
          file,
          '-frames:v',
          '1',
          '-vf',
          `format=rgb24,scale=${grid.replace('x', ':')}:flags=area`,
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ]);
        const colours: string[] = [];
        for (let i = 0; i < pixels.length; i += 3) {
          const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
          colours.push(
            Math.max(r, g, b) < 40
              ? 'black'
              : r > g && r > b
                ? 'red'
                : b > g
                  ? 'blue'
                  : 'green',
          );
        }
        return {
          size: video ? `${video.width}x${video.height}` : null,
          rotation: video?.side_data_list?.[0]?.rotation ?? 0,
          streams: probed.streams.map((s) => `${s.codec_name},${s.codec_type}`),
          colours: colours.join(' '),
        };
      };

      const tools = queue({ 'change-aspect-ratio': changeAspectRatio });
      const made: string[] = [];
      const reshape = async (file: string, values: Record<string, unknown>) => {
        const [job] = tools.run('change-aspect-ratio', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        return done;
      };
      const output = (done: { outputs: string[] }, grid?: string) =>
        look(path.join(outDir(), done.outputs[0]), grid);

      assert.equal(look(wide).colours, 'red green blue');

      // Fit at 9:16: the long side kept, bars above and below.
      const bars = await reshape(wide, {
        aspect: '9:16 Vertical',
        fit: 'Fit with Bars',
      });
      assert.equal(bars.status, 'done', bars.error ?? '');
      assert.deepEqual(bars.outputs, ['wide-9x16.mp4']);
      assert.equal(bars.note, undefined);
      assert.deepEqual(output(bars, '1x3'), {
        size: '720x1280',
        rotation: 0,
        streams: ['h264,video', 'aac,audio'],
        colours: 'black green black',
      });

      // Portrait at 16:9: bars at the sides; no sound in, none out.
      const sides = await reshape(tall, {
        aspect: '16:9 Landscape',
        fit: 'Fit with Bars',
      });
      assert.equal(sides.status, 'done', sides.error ?? '');
      const sidesLook = output(sides, '5x1');
      assert.equal(sidesLook.size, '1280x720');
      assert.deepEqual(sidesLook.streams, ['h264,video']);
      assert.equal(sidesLook.colours.split(' ')[0], 'black');
      assert.equal(sidesLook.colours.split(' ')[4], 'black');

      // Fill at 9:16: 406×720, unscaled, from the middle by default…
      const middle = await reshape(wide, {
        aspect: '9:16 Vertical',
        fit: 'Fill and Crop',
      });
      assert.equal(middle.status, 'done', middle.error ?? '');
      assert.equal(middle.note, undefined);
      assert.deepEqual(output(middle), {
        size: '406x720',
        rotation: 0,
        streams: ['h264,video', 'aac,audio'],
        colours: 'green green green',
      });
      // …from where it was put, or kept inside the picture if past it.
      const left = await reshape(wide, {
        aspect: '9:16 Vertical',
        fit: 'Fill and Crop',
        cropX: 0,
        cropY: 0,
      });
      assert.equal(output(left).colours.split(' ')[0], 'red');
      const right = await reshape(wide, {
        aspect: '9:16 Vertical',
        fit: 'Fill and Crop',
        cropX: 5000,
        cropY: 0,
      });
      assert.equal(output(right).size, '406x720');
      assert.equal(output(right).colours.split(' ')[2], 'blue');
      // Under Fit a position is ignored.
      const fitted = await reshape(wide, {
        aspect: '1:1 Square',
        fit: 'Fit with Bars',
        cropX: 0,
      });
      assert.equal(output(fitted, '1x3').colours, 'black green black');
      assert.equal(output(fitted).size, '1280x1280');

      // Custom, exactly the size typed: upscaled under Fill, and said so.
      const big = await reshape(wide, {
        aspect: 'Custom',
        width: 1080,
        height: 1920,
        fit: 'Fill and Crop',
      });
      assert.equal(big.status, 'done', big.error ?? '');
      assert.deepEqual(big.outputs, ['wide-1080x1920.mp4']);
      assert.match(big.note ?? '', /Upscaled from 406 × 720/);
      assert.equal(output(big).size, '1080x1920');

      // Already that shape: kept, and said so.
      const same = await reshape(wide, {
        aspect: '16:9 Landscape',
        fit: 'Fit with Bars',
      });
      assert.match(same.note ?? '', /already 16:9/);
      assert.equal(output(same).size, '1280x720');

      // A phone's sideways video is reshaped as it plays, with no tag.
      const upright = await reshape(turned, {
        aspect: '9:16 Vertical',
        fit: 'Fit with Bars',
      });
      assert.equal(upright.status, 'done', upright.error ?? '');
      assert.match(upright.note ?? '', /already 9:16/);
      assert.equal(output(upright).size, '720x1280');
      assert.equal(output(upright).rotation, 0);

      // None, the default, until a shape is chosen: nothing to make.
      const none = await reshape(wide, {});
      assert.equal(none.status, 'failed');
      assert.match(none.error ?? '', /Choose an aspect ratio first/);

      // Sizes it can't make, and a file with no video, fail with why.
      const tiny = await reshape(wide, {
        aspect: 'Custom',
        width: 8,
        height: 4,
      });
      assert.match(tiny.error ?? '', /at least 16 px/);
      const huge = await reshape(wide, {
        aspect: 'Custom',
        width: 8000,
        height: 4500,
      });
      assert.match(huge.error ?? '', /at most 4096 px/);
      const noVideo = await reshape(sound, { aspect: '1:1 Square' });
      assert.match(noVideo.error ?? '', /no video to reshape/);

      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );

  test('Crop Video works out the box', () => {
    const source = { width: 1280, height: 720 };
    const whole = { x: 0, y: 0, width: 1280, height: 720 };
    // 0 is the whole picture; a box is kept inside, even, at least 16.
    assert.deepEqual(
      boxOf(source, { left: 0, top: 0, width: 0, height: 0 }),
      whole,
    );
    assert.ok(isWhole(source, whole));
    assert.deepEqual(
      boxOf(source, { left: 101, top: 51, width: 641, height: 361 }),
      {
        x: 100,
        y: 50,
        width: 640,
        height: 360,
      },
    );
    assert.deepEqual(
      boxOf(source, { left: 1200, top: 700, width: 640, height: 4 }),
      {
        x: 640,
        y: 700,
        width: 640,
        height: 16,
      },
    );
    const box = { x: 100, y: 100, width: 400, height: 200 };
    // Moved whole, kept inside.
    assert.deepEqual(dragBox(source, box, 'move', 50, -500), {
      ...box,
      x: 150,
      y: 0,
    });
    // A corner moves its edges; the opposite ones stay put.
    assert.deepEqual(dragBox(source, box, { x: -1, y: -1 }, -40, 20), {
      x: 60,
      y: 120,
      width: 440,
      height: 180,
    });
    assert.deepEqual(dragBox(source, box, { x: 1, y: 0 }, 2000, 0), {
      ...box,
      width: 1180,
    });
    // Never smaller than 16.
    assert.deepEqual(dragBox(source, box, { x: 1, y: 1 }, -1000, -1000), {
      ...box,
      width: 16,
      height: 16,
    });
    // Held to 1:1: a corner follows the further way; a side grows the
    // other way about the centre.
    const square = { width: 1, height: 1 };
    assert.deepEqual(
      dragBox(source, { ...box, height: 400 }, { x: 1, y: 1 }, 100, 20, square),
      {
        x: 100,
        y: 100,
        width: 500,
        height: 500,
      },
    );
    assert.deepEqual(
      dragBox(
        source,
        { x: 400, y: 200, width: 200, height: 200 },
        { x: 1, y: 0 },
        100,
        0,
        square,
      ),
      {
        x: 400,
        y: 150,
        width: 300,
        height: 300,
      },
    );
    // As tall as fits about its centre, at most (300 from the top).
    assert.deepEqual(
      dragBox(
        source,
        { x: 400, y: 200, width: 200, height: 200 },
        { x: 1, y: 0 },
        1000,
        0,
        square,
      ),
      {
        x: 400,
        y: 0,
        width: 600,
        height: 600,
      },
    );
    // Shrinking by a corner follows the further way too (left, not up).
    assert.deepEqual(
      dragBox(
        source,
        { x: 400, y: 0, width: 720, height: 720 },
        { x: 1, y: 1 },
        -300,
        -60,
        square,
      ),
      { x: 400, y: 0, width: 420, height: 420 },
    );
    // A shape chosen: its largest box, where the box was.
    assert.deepEqual(shapeBox(source, whole, { width: 9, height: 16 }), {
      x: 436,
      y: 0,
      width: 406,
      height: 720,
    });
    assert.deepEqual(
      shapeBox(source, { x: 0, y: 0, width: 100, height: 100 }, square),
      {
        x: 0,
        y: 0,
        width: 720,
        height: 720,
      },
    );
  });

  test(
    'Crop Video keeps the box, unscaled',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'crop');
      await fs.mkdir(dir, { recursive: true });
      // 1280×720, green with a red left edge (160 px) and a blue right one.
      const edged = path.join(dir, 'edged.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'color=c=green:s=1280x720:d=1:r=25,drawbox=x=0:y=0:w=160:h=ih:c=red:t=fill,drawbox=x=1120:y=0:w=160:h=ih:c=blue:t=fill',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:v',
        'mpeg4',
        '-q:v',
        '2',
        '-c:a',
        'aac',
        '-shortest',
        edged,
      ]);
      const silent = path.join(dir, 'silent.mp4');
      ffmpegOk(['-i', edged, '-an', '-c', 'copy', silent]);
      // Stored 1280×720 with a phone's 90° tag: seen as 720×1280, its red
      // edge at the bottom.
      const turned = path.join(dir, 'turned.mp4');
      ffmpegOk(['-display_rotation', '90', '-i', edged, '-c', 'copy', turned]);
      const sound = path.join(dir, 'sound.m4a');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:a',
        'aac',
        sound,
      ]);

      /** Its size, tag, streams, and its first frame's colour. */
      const look = (file: string) => {
        const probed = JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'stream=codec_type,codec_name,width,height:stream_side_data=rotation',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as {
          streams: {
            codec_type: string;
            codec_name: string;
            width?: number;
            height?: number;
            side_data_list?: { rotation?: number }[];
          }[];
        };
        const video = probed.streams.find((s) => s.codec_type === 'video');
        const [r, g, b] = ffmpegOk([
          '-i',
          file,
          '-frames:v',
          '1',
          '-vf',
          'format=rgb24,scale=1:1:flags=area',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ]);
        return {
          size: video ? `${video.width}x${video.height}` : null,
          rotation: video?.side_data_list?.[0]?.rotation ?? 0,
          streams: probed.streams.map((s) => `${s.codec_name},${s.codec_type}`),
          colour: r > g && r > b ? 'red' : b > g ? 'blue' : 'green',
        };
      };

      const tools = queue({ 'crop-video': cropVideo });
      const made: string[] = [];
      const crop = async (file: string, values: Record<string, unknown>) => {
        const [job] = tools.run('crop-video', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        return {
          ...done,
          look: done.outputs[0]
            ? look(path.join(outDir(), done.outputs[0]))
            : null,
        };
      };

      // The red edge: exactly the box, H.264 and AAC.
      const left = await crop(edged, {
        left: 0,
        top: 100,
        width: 160,
        height: 300,
      });
      assert.equal(left.status, 'done', left.error ?? '');
      assert.deepEqual(left.outputs, ['edged-cropped.mp4']);
      assert.deepEqual(left.look, {
        size: '160x300',
        rotation: 0,
        streams: ['h264,video', 'aac,audio'],
        colour: 'red',
      });
      // The blue edge; a box past the picture is brought inside it.
      const right = await crop(edged, {
        left: 5000,
        top: 5000,
        width: 120,
        height: 120,
      });
      assert.equal(right.status, 'done', right.error ?? '');
      assert.equal(right.look?.size, '120x120');
      assert.equal(right.look?.colour, 'blue');
      // The middle, with no sound in or out.
      const middle = await crop(silent, {
        left: 400,
        top: 200,
        width: 480,
        height: 320,
      });
      assert.deepEqual(middle.look?.streams, ['h264,video']);
      assert.equal(middle.look?.colour, 'green');
      // A phone's sideways video is cropped as it plays: its bottom is red.
      const bottom = await crop(turned, {
        left: 0,
        top: 1120,
        width: 720,
        height: 160,
      });
      assert.equal(bottom.status, 'done', bottom.error ?? '');
      assert.deepEqual(
        {
          size: bottom.look?.size,
          rotation: bottom.look?.rotation,
          colour: bottom.look?.colour,
        },
        { size: '720x160', rotation: 0, colour: 'red' },
      );

      // The whole picture (the default), or no video, fails with why.
      const nothing = await crop(edged, {});
      assert.equal(nothing.status, 'failed');
      assert.match(nothing.error ?? '', /Drag the box's edges/);
      const noVideo = await crop(sound, {
        left: 0,
        top: 0,
        width: 100,
        height: 100,
      });
      assert.match(noVideo.error ?? '', /no video to crop/);

      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );

  test('Change Speed works out lengths and sound steps', () => {
    assert.equal(parseSpeed('1.25×'), 1.25);
    assert.equal(parseSpeed('4x'), 4);
    assert.equal(parseSpeed('5×'), null);
    assert.equal(parseSpeed('fast'), null);
    assert.equal(lengthAt(8, 2), 4);
    assert.deepEqual(tempoSteps(2), ['atempo=2']);
    assert.deepEqual(tempoSteps(4), ['atempo=2', 'atempo=2']);
    assert.deepEqual(tempoSteps(3), ['atempo=2', 'atempo=1.5']);
    assert.deepEqual(tempoSteps(0.25), ['atempo=0.5', 'atempo=0.5']);
    assert.deepEqual(tempoSteps(0.75), ['atempo=0.75']);
  });

  test(
    'Change Speed plays a video faster or slower, pitch kept',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'speed');
      await fs.mkdir(dir, { recursive: true });
      // Four seconds at 25 fps, with a tone.
      const clip = path.join(dir, 'clip.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=4:size=320x240:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=4',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-shortest',
        clip,
      ]);
      const silent = path.join(dir, 'silent.mp4');
      ffmpegOk(['-i', clip, '-an', '-c', 'copy', silent]);
      const turned = path.join(dir, 'turned.mp4');
      ffmpegOk(['-display_rotation', '90', '-i', clip, '-c', 'copy', turned]);
      const sound = path.join(dir, 'sound.m4a');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:a',
        'aac',
        sound,
      ]);

      /** Each stream's codec, length and (video) size and frame rate. */
      const streamsOf = (file: string) =>
        (
          JSON.parse(
            spawnSync(vendorFfprobe, [
              '-v',
              'error',
              '-show_entries',
              'stream=codec_type,codec_name,duration,width,height,avg_frame_rate:stream_side_data=rotation',
              '-of',
              'json',
              file,
            ]).stdout.toString(),
          ) as {
            streams: {
              codec_type: string;
              codec_name: string;
              duration: string;
              width?: number;
              height?: number;
              avg_frame_rate: string;
              side_data_list?: { rotation?: number }[];
            }[];
          }
        ).streams;
      const fps = (rate: string) => {
        const [top, bottom] = rate.split('/').map(Number);
        return top / bottom;
      };

      const tools = queue({ 'change-speed': changeSpeed });
      const made: string[] = [];
      const change = async (file: string, values: Record<string, unknown>) => {
        const [job] = tools.run('change-speed', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        return {
          ...done,
          streams: done.outputs[0]
            ? streamsOf(path.join(outDir(), done.outputs[0]))
            : [],
        };
      };

      // 2×: half as long, picture and sound alike, at the same frame rate.
      const fast = await change(clip, { speed: '2×' });
      assert.equal(fast.status, 'done', fast.error ?? '');
      assert.deepEqual(fast.outputs, ['clip-2x.mp4']);
      const [fastVideo, fastAudio] = fast.streams;
      assert.deepEqual(
        [fastVideo.codec_name, fastAudio.codec_name],
        ['h264', 'aac'],
      );
      assert.ok(
        Math.abs(Number(fastVideo.duration) - 2) < 0.1,
        fastVideo.duration,
      );
      assert.ok(
        Math.abs(Number(fastAudio.duration) - 2) < 0.1,
        fastAudio.duration,
      );
      assert.ok(
        Math.abs(fps(fastVideo.avg_frame_rate) - 25) < 0.5,
        fastVideo.avg_frame_rate,
      );

      // 4×: a quarter as long, still 25 fps, not 100.
      const fastest = await change(clip, { speed: '4×' });
      assert.ok(Math.abs(Number(fastest.streams[0].duration) - 1) < 0.1);
      assert.ok(
        fps(fastest.streams[0].avg_frame_rate) <= 25.5,
        fastest.streams[0].avg_frame_rate,
      );

      // 0.5× and 0.25×: twice and four times as long, sound too.
      const slow = await change(clip, { speed: '0.5×' });
      assert.deepEqual(slow.outputs, ['clip-0.5x.mp4']);
      for (const stream of slow.streams) {
        assert.ok(
          Math.abs(Number(stream.duration) - 8) < 0.15,
          stream.duration,
        );
      }
      const slowest = await change(clip, { speed: '0.25×' });
      for (const stream of slowest.streams) {
        assert.ok(
          Math.abs(Number(stream.duration) - 16) < 0.2,
          stream.duration,
        );
      }

      // Remove Audio: no sound out.
      const quiet = await change(clip, { speed: '1.5×', removeAudio: true });
      assert.equal(quiet.status, 'done', quiet.error ?? '');
      assert.deepEqual(
        quiet.streams.map((s) => s.codec_type),
        ['video'],
      );
      // No sound in, none out.
      const none = await change(silent, { speed: '2×' });
      assert.equal(none.status, 'done', none.error ?? '');
      assert.deepEqual(
        none.streams.map((s) => s.codec_type),
        ['video'],
      );
      // A phone's sideways video comes out upright, with no tag.
      const upright = await change(turned, { speed: '2×' });
      assert.equal(upright.streams[0].width, 240);
      assert.equal(upright.streams[0].height, 320);
      assert.equal(upright.streams[0].side_data_list?.[0]?.rotation ?? 0, 0);

      // 1×, or no video, fails with why.
      const same = await change(clip, { speed: '1×' });
      assert.equal(same.status, 'failed');
      assert.match(same.error ?? '', /other than 1×/);
      const noVideo = await change(sound, { speed: '2×' });
      assert.match(noVideo.error ?? '', /no video to speed up/);

      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );

  test(
    'Video to GIF turns a part of a video into a looping GIF',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'gif');
      await fs.mkdir(dir, { recursive: true });
      // Four seconds at 25 fps, with a tone, 640 wide.
      const clip = path.join(dir, 'clip.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=4:size=640x360:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=4',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-shortest',
        clip,
      ]);
      const turned = path.join(dir, 'turned.mp4');
      ffmpegOk(['-display_rotation', '90', '-i', clip, '-c', 'copy', turned]);
      const sound = path.join(dir, 'sound.m4a');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:a',
        'aac',
        sound,
      ]);

      /** The GIF's streams, size and frame count. */
      const gifOf = (file: string) =>
        (
          JSON.parse(
            spawnSync(vendorFfprobe, [
              '-v',
              'error',
              '-count_frames',
              '-show_entries',
              'stream=codec_type,codec_name,width,height,nb_read_frames',
              '-of',
              'json',
              file,
            ]).stdout.toString(),
          ) as {
            streams: {
              codec_type: string;
              codec_name: string;
              width: number;
              height: number;
              nb_read_frames: string;
            }[];
          }
        ).streams;

      const tools = queue({ 'video-to-gif': videoToGif });
      const made: string[] = [];
      const make = async (file: string, values: Record<string, unknown>) => {
        const [job] = tools.run('video-to-gif', {
          files: [file],
          links: [],
          values: { width: '320 px', frameRate: '10 fps', ...values },
        });
        const result = await settled(tools, job.id);
        made.push(...result.outputs);
        const out = result.outputs[0];
        return {
          ...result,
          streams: out ? gifOf(path.join(outDir(), out)) : [],
          bytes: out ? statSync(path.join(outDir(), out)).size : 0,
        };
      };

      // 1 s to 3 s at 320 px and 10 fps: one GIF stream, 320×180, 20 frames.
      const part = await make(clip, { start: 1, end: 3 });
      assert.equal(part.status, 'done', part.error ?? '');
      assert.deepEqual(part.outputs, ['clip.gif']);
      assert.equal(part.note, undefined);
      assert.equal(part.streams.length, 1);
      assert.equal(part.streams[0].codec_name, 'gif');
      assert.equal(part.streams[0].width, 320);
      assert.equal(part.streams[0].height, 180);
      const frames = Number(part.streams[0].nb_read_frames);
      assert.ok(Math.abs(frames - 20) <= 1, String(frames));
      // It loops forever: the NETSCAPE2.0 block, with a count of 0.
      const bytes = readFileSync(path.join(outDir(), 'clip.gif'));
      const loop = bytes.indexOf('NETSCAPE2.0');
      assert.ok(loop > 0, 'no loop block');
      assert.equal(bytes.readUInt16LE(loop + 13), 0);
      assert.equal(gifPlays(bytes), Infinity);

      // Loop off: no loop block, so it plays once and stops.
      const once = await make(clip, { start: 1, end: 2, loop: false });
      assert.equal(once.status, 'done', once.error ?? '');
      const onceBytes = readFileSync(path.join(outDir(), once.outputs[0]));
      assert.equal(onceBytes.indexOf('NETSCAPE2.0'), -1);
      assert.equal(gifPlays(onceBytes), 1);

      // A higher frame rate gives more frames over the same part.
      const smooth = await make(clip, {
        start: 1,
        end: 3,
        frameRate: '24 fps',
      });
      const more = Number(smooth.streams[0].nb_read_frames);
      assert.ok(Math.abs(more - 48) <= 2, String(more));

      // A width over the video's keeps the video's own: never enlarged.
      const wide = await make(clip, { start: 0, end: 1, width: '960 px' });
      assert.equal(wide.streams[0].width, 640);
      assert.equal(wide.streams[0].height, 360);

      // An End past the video's end keeps the rest, and says so.
      const rest = await make(clip, { start: 3, end: 30 });
      assert.equal(rest.status, 'done', rest.error ?? '');
      assert.match(rest.note ?? '', /past the end of the video/);
      const tail = Number(rest.streams[0].nb_read_frames);
      assert.ok(Math.abs(tail - 10) <= 1, String(tail));

      // A phone's sideways video comes out upright.
      const upright = await make(turned, { start: 0, end: 1 });
      assert.equal(upright.streams[0].width, 320);
      assert.ok(
        Math.abs(upright.streams[0].height - 569) <= 1,
        String(upright.streams[0].height),
      );

      // Noise barely compresses: a big GIF says how to make it smaller.
      const noisy = path.join(dir, 'noisy.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'color=gray:size=960x540:rate=30:duration=2,noise=alls=100:allf=t',
        '-c:v',
        'mpeg4',
        '-q:v',
        '2',
        noisy,
      ]);
      const big = await make(noisy, {
        start: 0,
        end: 2,
        width: '960 px',
        frameRate: '30 fps',
      });
      assert.equal(big.status, 'done', big.error ?? '');
      assert.ok(big.bytes > 10 * 1024 * 1024, String(big.bytes));
      assert.match(big.note ?? '', /This GIF is \d+ MB\. A shorter part/);

      // No video, or an End before Start, fails with why.
      const noVideo = await make(sound, { start: 0, end: 1 });
      assert.equal(noVideo.status, 'failed');
      assert.match(noVideo.error ?? '', /no video to turn into a GIF/);
      const backwards = await make(clip, { start: 2, end: 1 });
      assert.equal(backwards.status, 'failed');
      assert.match(backwards.error ?? '', /End must be after Start/);

      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );

  test(
    "a GIF's frame delays are read from its own blocks",
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'gif-delays');
      await fs.mkdir(dir, { recursive: true });
      /** A two-second GIF at `rate` fps, as Video to GIF makes them. */
      const make = (rate: number) => {
        const file = path.join(dir, `${rate}.gif`);
        ffmpegOk([
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=2:size=160x90:rate=25',
          '-filter_complex',
          `fps=${rate},split[a][b];[a]palettegen[p];[b][p]paletteuse`,
          '-loop',
          '0',
          file,
        ]);
        return file;
      };
      /** Each frame's length as ffprobe reads it, in ms. */
      const probed = (file: string) =>
        spawnSync(vendorFfprobe, [
          '-v',
          'error',
          '-show_entries',
          'packet=duration_time',
          '-of',
          'csv=p=0',
          file,
        ])
          .stdout.toString()
          .trim()
          .split('\n')
          .map((line) => Math.round(Number(line) * 1000));
      for (const rate of [10, 15, 24]) {
        const file = make(rate);
        const delays = gifDelays(readFileSync(file));
        assert.deepEqual(delays, probed(file), `${rate} fps`);
        // 15 fps can't be kept in hundredths of a second: 60s and 70s.
        const total = delays!.reduce((sum, delay) => sum + delay, 0);
        assert.ok(Math.abs(total - 2000) <= 10, `${rate} fps: ${total} ms`);
      }
      // A delay of 10 ms or less plays as 100 ms, as in browsers; not a
      // GIF at all, nothing.
      const fast = readFileSync(make(10));
      const at = fast.indexOf(Buffer.from([0x21, 0xf9, 0x04]));
      fast.writeUInt16LE(1, at + 4);
      assert.equal(gifDelays(fast)![0], 100);
      // How many times it plays: over and over, a set number, or once.
      assert.equal(gifPlays(fast), Infinity);
      const thrice = path.join(dir, 'thrice.gif');
      ffmpegOk(['-i', make(10), '-loop', '2', thrice]);
      assert.equal(gifPlays(readFileSync(thrice)), 3);
      const once = path.join(dir, 'once.gif');
      ffmpegOk(['-i', make(10), '-loop', '-1', once]);
      assert.equal(gifPlays(readFileSync(once)), 1);
      assert.equal(
        gifDelays(new TextEncoder().encode('not a gif at all')),
        null,
      );
    },
  );

  test(
    'a preview runs the tool without a job, and can be stopped',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'preview');
      const into = path.join(dir, 'previews');
      await fs.mkdir(dir, { recursive: true });
      const clip = path.join(dir, 'clip.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=4:size=640x360:rate=25',
        '-c:v',
        'mpeg4',
        clip,
      ]);
      const tools = queue({
        'video-to-gif': videoToGif,
        'trim-video': trimVideo,
      });
      const values = { start: 1, end: 2, width: '320 px', frameRate: '10 fps' };
      const listed: string[] = [];
      tools.on('job-updated', (job) => listed.push(job.id));

      // The GIF the tool would make: written in the folder given, never
      // in the output folder, and no job is listed.
      const made = await tools.preview(
        'video-to-gif',
        { file: clip, values },
        { dir: into, signal: new AbortController().signal },
      );
      assert.equal(path.dirname(made.output), into);
      assert.match(path.basename(made.output), /clip\.gif$/);
      assert.equal(
        readFileSync(made.output).subarray(0, 6).toString(),
        'GIF89a',
      );
      assert.equal(made.note, undefined);
      assert.deepEqual(listed, []);
      assert.deepEqual(tools.list(), []);
      assert.equal(existsSync(path.join(outDir(), 'clip.gif')), false);

      // The same as running it: byte for byte.
      const [job] = tools.run('video-to-gif', {
        files: [clip],
        links: [],
        values,
      });
      const run = await settled(tools, job.id);
      assert.equal(run.status, 'done', run.error ?? '');
      const saved = path.join(outDir(), run.outputs[0]);
      assert.ok(readFileSync(saved).equals(readFileSync(made.output)));
      rmSync(saved);
      rmSync(made.output);

      // Stopped part way, it says so and leaves nothing behind.
      const stop = new AbortController();
      const stopped = tools.preview(
        'video-to-gif',
        { file: clip, values: { ...values, start: 0, end: 4 } },
        { dir: into, signal: stop.signal },
      );
      setTimeout(() => stop.abort(), 20);
      await assert.rejects(stopped, /Cancelled/);
      assert.deepEqual(readdirSync(into), []);

      // Its errors are the tool's own; a tool that doesn't preview can't.
      await assert.rejects(
        tools.preview(
          'video-to-gif',
          { file: clip, values: { ...values, start: 3, end: 2 } },
          { dir: into, signal: new AbortController().signal },
        ),
        /End must be after Start/,
      );
      await assert.rejects(
        tools.preview(
          'trim-video',
          { file: clip, values: { start: 0, end: 1 } },
          { dir: into, signal: new AbortController().signal },
        ),
        /can't be previewed/,
      );
      assert.deepEqual(readdirSync(into), []);
    },
  );

  test(
    "an editor's frames and waveform (Trim Video's timeline)",
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'timeline');
      await fs.mkdir(dir, { recursive: true });
      const loud = path.join(dir, 'loud.mov');
      const silent = path.join(dir, 'silent.mp4');
      // Two seconds of tone, then two of silence.
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=4:size=320x240:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2,apad=whole_dur=4',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-shortest',
        loud,
      ]);
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=2:size=320x240:rate=25',
        '-c:v',
        'mpeg4',
        silent,
      ]);

      // A frame, as tall as asked for; none past the end.
      const frame = await frameAt(vendorFfmpeg, loud, 1.5, 112);
      assert.match(frame ?? '', /^data:image\/jpeg;base64,/);
      assert.equal(await frameAt(vendorFfmpeg, loud, 60, 112), null);

      // Loud where the tone is, quiet after it, the loudest at 1.
      const peaks = await waveform(vendorFfmpeg, loud, 40);
      assert.equal(peaks?.length, 40);
      assert.equal(Math.max(...(peaks ?? [])), 1);
      assert.ok((peaks?.[5] ?? 0) > 0.5, String(peaks?.[5]));
      assert.ok((peaks?.[35] ?? 1) < 0.05, String(peaks?.[35]));
      // No sound at all is no waveform.
      assert.equal(await waveform(vendorFfmpeg, silent, 40), null);
    },
  );

  test(
    'an HEVC video fails with a message that says why',
    { skip: process.platform !== 'darwin' && 'macOS only' },
    async () => {
      // Made with macOS's own encoder; Offlane's FFmpeg can't decode it.
      const hevc = path.join(tmp, 'iphone.mp4');
      const made = spawnSync(path.join(bundledBinDir, 'ffmpeg'), [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=320x240:rate=25',
        '-c:v',
        'hevc_videotoolbox',
        '-tag:v',
        'hvc1',
        hevc,
      ]);
      assert.equal(made.status, 0, String(made.stderr));
      const tools = queue({ 'compress-video': compressVideo });
      const [job] = tools.run('compress-video', {
        files: [hevc],
        links: [],
        values: { quality: 50 },
      });
      const done = await settled(tools, job.id);
      assert.equal(done.status, 'failed');
      assert.equal(
        done.error,
        'This video is in HEVC (H.265), which Offlane can’t convert yet.',
      );
      // Its partial output was deleted.
      assert.ok(
        !readdirSync(outDir()).some((name) => name.startsWith('iphone')),
      );
    },
  );
  test(
    'Clean Up Audio takes out noise and long pauses and evens out the volume',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'clean');
      await fs.mkdir(dir, { recursive: true });
      // "Speech": quiet bursts of a tone, with a 3-second pause from 2 s to
      // 5 s, over a room's pink noise.
      const noisy = path.join(dir, 'noisy.wav');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        "aevalsrc='0.1*sin(2*PI*300*t)*lt(mod(t,0.3),0.2)*(lt(t,2)+gte(t,5))':s=44100:d=7",
        '-f',
        'lavfi',
        '-i',
        'anoisesrc=c=pink:a=0.01:r=44100:d=7',
        '-filter_complex',
        '[0][1]amix=inputs=2:normalize=0',
        '-c:a',
        'pcm_s16le',
        noisy,
      ]);
      // A steady, quiet tune with no pauses, cover art and a title.
      const tone = path.join(dir, 'tone.mp3');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=4:sample_rate=44100',
        '-af',
        'volume=0.05',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        tone,
      ]);
      const art = path.join(dir, 'cover.jpg');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'color=red:size=64x64',
        '-frames:v',
        '1',
        art,
      ]);
      const song = path.join(dir, 'song.mp3');
      ffmpegOk([
        '-i',
        tone,
        '-i',
        art,
        '-map',
        '0',
        '-map',
        '1',
        '-c',
        'copy',
        '-disposition:v',
        'attached_pic',
        '-metadata',
        'title=Song',
        song,
      ]);
      const wma = path.join(dir, 'talk.wma');
      ffmpegOk(['-i', noisy, '-c:a', 'wmav2', wma]);
      const silent = path.join(dir, 'silent.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=160x120:rate=10',
        '-c:v',
        'mpeg4',
        silent,
      ]);

      /** What FFmpeg prints for `filter` run over `file`. */
      const measure = (file: string, filter: string) =>
        String(
          spawnSync(vendorFfmpeg, [
            '-hide_banner',
            '-nostats',
            '-i',
            file,
            '-af',
            filter,
            '-f',
            'null',
            '-',
          ]).stderr,
        );
      /** Integrated loudness, LUFS: the summary, after a line per frame. */
      const loudnessOf = (file: string) =>
        Number(
          [...measure(file, 'ebur128').matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(
            -1,
          )?.[1],
        );
      /** RMS level from `from` to `to` seconds, dBFS. */
      const levelOf = (file: string, from: number, to: number) =>
        Number(
          /RMS level dB: (-?[\d.]+)/.exec(
            measure(
              file,
              `atrim=${from}:${to},astats=measure_perchannel=none:measure_overall=RMS_level`,
            ),
          )?.[1],
        );
      const probe = (file: string) =>
        JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'format=duration:format_tags=title:stream=codec_type,codec_name,sample_rate:stream_disposition=attached_pic',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as {
          format: { duration: string; tags?: { title?: string } };
          streams: {
            codec_type: string;
            codec_name: string;
            sample_rate?: string;
            disposition?: { attached_pic?: number };
          }[];
        };

      const tools = queue({ 'clean-up-audio': cleanUpAudio });
      const made: string[] = [];
      const clean = async (file: string, values: Record<string, unknown>) => {
        const [job] = tools.run('clean-up-audio', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        const out = done.outputs[0] ? path.join(outDir(), done.outputs[0]) : '';
        return { ...done, out };
      };

      // Everything on: the pause is cut to 0.7 s, the rest made -16 LUFS,
      // still a 44.1 kHz 16-bit WAV.
      const all = await clean(noisy, {
        reduceNoise: true,
        normalizeVolume: true,
        removeSilence: true,
      });
      assert.equal(all.status, 'done', all.error ?? '');
      assert.deepEqual(all.outputs, ['noisy-clean.wav']);
      const allProbe = probe(all.out);
      assert.ok(
        Math.abs(Number(allProbe.format.duration) - 4.7) < 0.3,
        allProbe.format.duration,
      );
      assert.deepEqual(
        [allProbe.streams[0].codec_name, allProbe.streams[0].sample_rate],
        ['pcm_s16le', '44100'],
      );
      assert.ok(
        Math.abs(loudnessOf(all.out) + 16) < 1,
        `${loudnessOf(all.out)}`,
      );
      assert.match(all.note ?? '', /Pauses shortened: 7 s → 4\.\d s\./);

      // One bar over three passes, every report seen (the queue passes on
      // only a few a second): never backwards, and full at the end, though
      // the cleaned sound is shorter than the file.
      const ffmpeg = resolveFfmpeg(vendorStore(path.join(tmp, 'toolkits')))!;
      const reports: number[] = [];
      const traced = path.join(dir, 'traced.wav');
      await cleanUpAudio.run({
        input: noisy,
        inputs: [noisy],
        values: {
          reduceNoise: true,
          normalizeVolume: true,
          removeSilence: true,
        },
        signal: new AbortController().signal,
        progress: (percent) => void (percent !== null && reports.push(percent)),
        note: () => {},
        outputPath: () => traced,
        ffmpeg: () => ffmpeg,
        run: runProgram,
      });
      assert.ok(
        reports.every((value, i) => i === 0 || value >= reports[i - 1]),
        reports.join(),
      );
      assert.ok(reports.some((value) => value > 15 && value < 25));
      assert.ok(reports.some((value) => value > 55 && value < 65));
      assert.equal(reports.at(-1), 100, reports.join());
      rmSync(traced);

      // Reduce Noise alone: the pause is much quieter, the tone isn't, and
      // the length is kept.
      const denoised = await clean(noisy, {
        reduceNoise: true,
        normalizeVolume: false,
        removeSilence: false,
      });
      assert.equal(denoised.status, 'done', denoised.error ?? '');
      assert.ok(
        Math.abs(Number(probe(denoised.out).format.duration) - 7) < 0.05,
      );
      const pause = [levelOf(noisy, 2.5, 4.5), levelOf(denoised.out, 2.5, 4.5)];
      assert.ok(pause[0] - pause[1] > 8, pause.join(' → '));
      const bursts = [levelOf(noisy, 0, 2), levelOf(denoised.out, 0, 2)];
      assert.ok(Math.abs(bursts[0] - bursts[1]) < 1.5, bursts.join(' → '));
      assert.equal(denoised.note, undefined);

      // An MP3 stays an MP3 at its rate, with its cover art and title; a
      // steady tune isn't taken for noise, and has no pauses to cut.
      const tune = await clean(song, {
        reduceNoise: true,
        normalizeVolume: true,
        removeSilence: true,
      });
      assert.equal(tune.status, 'done', tune.error ?? '');
      assert.deepEqual(tune.outputs, ['song-clean.mp3']);
      const tuneProbe = probe(tune.out);
      assert.deepEqual(
        tuneProbe.streams.map((s) => [
          s.codec_name,
          s.disposition?.attached_pic ?? 0,
        ]),
        [
          ['mp3', 0],
          ['mjpeg', 1],
        ],
      );
      assert.equal(tuneProbe.streams[0].sample_rate, '44100');
      assert.equal(tuneProbe.format.tags?.title, 'Song');
      assert.ok(Math.abs(Number(tuneProbe.format.duration) - 4) < 0.1);
      assert.ok(
        Math.abs(loudnessOf(tune.out) + 16) < 1,
        `${loudnessOf(tune.out)}`,
      );
      assert.equal(tune.note, 'It had no long pauses to shorten.');
      const kept = await clean(song, {
        reduceNoise: true,
        normalizeVolume: false,
        removeSilence: false,
      });
      const music = [levelOf(song, 0.5, 3.5), levelOf(kept.out, 0.5, 3.5)];
      assert.ok(Math.abs(music[0] - music[1]) < 2, music.join(' → '));

      // WMA, which Offlane can't make, comes out as M4A, and says so.
      const talk = await clean(wma, { removeSilence: false });
      assert.equal(talk.status, 'done', talk.error ?? '');
      assert.deepEqual(talk.outputs, ['talk-clean.m4a']);
      assert.equal(probe(talk.out).streams[0].codec_name, 'aac');
      assert.match(talk.note ?? '', /Saved as M4A/);

      // Nothing to do, or no sound, fails with why.
      const nothing = await clean(noisy, {
        reduceNoise: false,
        normalizeVolume: false,
        removeSilence: false,
      });
      assert.equal(nothing.status, 'failed');
      assert.match(nothing.error ?? '', /Turn on/);
      const mute = await clean(silent, {});
      assert.equal(mute.status, 'failed');
      assert.match(mute.error ?? '', /no sound to clean up/);

      for (const name of made) rmSync(path.join(outDir(), name));
    },
  );
  test(
    'Extract Audio lists a video’s tracks and saves the picked ones',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'extract');
      await fs.mkdir(dir, { recursive: true });
      const picture = [
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=2:size=160x120:rate=10',
      ];
      const tone = (hz: number, layout = 'stereo') => [
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${hz}:duration=2:sample_rate=48000,aformat=channel_layouts=${layout}`,
      ];
      // A film with three tracks: English AAC (the default), an English
      // AC-3 5.1 commentary, and Spanish Opus.
      const film = path.join(dir, 'film.mkv');
      ffmpegOk([
        ...picture,
        ...tone(440),
        ...tone(550, '5.1'),
        ...tone(660),
        '-map',
        '0',
        '-map',
        '1',
        '-map',
        '2',
        '-map',
        '3',
        '-c:v',
        'mpeg4',
        '-c:a:0',
        'aac',
        '-c:a:1',
        'ac3',
        '-c:a:2',
        'libopus',
        '-metadata:s:a:0',
        'language=eng',
        '-metadata:s:a:1',
        'language=eng',
        '-metadata:s:a:1',
        'title=Commentary',
        '-metadata:s:a:2',
        'language=spa',
        '-disposition:a:0',
        'default',
        '-disposition:a:1',
        '0',
        '-disposition:a:2',
        '0',
        film,
      ]);
      // One AAC track, in an MP4.
      const clip = path.join(dir, 'clip.mp4');
      ffmpegOk([
        ...picture,
        ...tone(440),
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-shortest',
        clip,
      ]);
      // A camera's MOV with big-endian PCM.
      const camera = path.join(dir, 'camera.mov');
      ffmpegOk([
        ...picture,
        ...tone(440),
        '-c:v',
        'mpeg4',
        '-c:a',
        'pcm_s16be',
        '-shortest',
        camera,
      ]);
      const silent = path.join(dir, 'silent.mp4');
      ffmpegOk([...picture, '-c:v', 'mpeg4', silent]);

      const probe = (file: string) =>
        JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'format=duration:stream=codec_type,codec_name,channels,sample_rate',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as {
          format: { duration: string };
          streams: {
            codec_type: string;
            codec_name: string;
            channels?: number;
            sample_rate?: string;
          }[];
        };

      // The tracks, as the picker lists them.
      const tracks = await audioTracks(vendorFfprobe, film);
      assert.deepEqual(
        tracks.map((track) => [
          track.index,
          track.label,
          track.codec,
          track.channels,
          track.isDefault,
        ]),
        [
          [0, 'English', 'aac', 2, true],
          [1, 'English (Commentary)', 'ac3', 6, false],
          [2, 'Spanish', 'opus', 2, false],
        ],
      );
      assert.equal(
        trackDetails(tracks[1]).split(' · ').slice(0, 3).join(' · '),
        'AC-3 · 5.1 · 48 kHz',
      );
      assert.deepEqual(await audioTracks(vendorFfprobe, silent), []);
      // Each track's own waveform, as its player in the picker draws it;
      // none for a track the file doesn't have.
      for (const index of [0, 1, 2]) {
        const peaks = await waveform(vendorFfmpeg, film, 20, index);
        assert.equal(peaks?.length, 20, `track ${index}`);
      }
      assert.equal(await waveform(vendorFfmpeg, film, 20, 5), null);
      // What Original makes, as the Format menu names it beside Original.
      assert.deepEqual(
        tracks.map((track) => formatName(originalFile(track.codec).ext)),
        ['M4A', 'M4A', 'Opus'],
      );
      assert.equal(originalFile('ac3').how, 'm4a');
      assert.equal(originalFile('pcm_s16be').ext, 'aiff');
      // A file that marks no default plays, and so ticks, its first.
      const [only] = await audioTracks(vendorFfprobe, clip);
      assert.equal(only.isDefault, true);
      assert.equal(only.label, 'Track 1');

      // The list option: untrusted text falls back, a list is tidied.
      const listed = { tracks: editorList('Tracks') };
      assert.equal(parseValues(listed, { tracks: '2,0,2' }).tracks, '0,2');
      assert.equal(parseValues(listed, { tracks: '1;rm -rf' }).tracks, '');
      assert.equal(parseValues(listed, { tracks: [1, 2] }).tracks, '');
      assert.equal(inBar(listed, 'tracks', { tracks: '0' }), false);

      const tools = queue({ 'extract-audio': extractAudio });
      const made: string[] = [];
      const extract = async (file: string, values: Record<string, unknown>) => {
        const [job] = tools.run('extract-audio', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        made.push(...done.outputs);
        return {
          ...done,
          outs: done.outputs.map((name) => path.join(outDir(), name)),
        };
      };

      // Original, all three: each copied as it is, in its own file type;
      // AC-3, which no audio file holds, becomes M4A (AAC), still 5.1.
      const all = await extract(film, { tracks: '0,1,2', format: 'Original' });
      assert.equal(all.status, 'done', all.error ?? '');
      assert.deepEqual(all.outputs, [
        'film - English.m4a',
        'film - English (Commentary).m4a',
        'film - Spanish.opus',
      ]);
      assert.deepEqual(
        all.outs.map((out) => {
          const [stream] = probe(out).streams;
          return [
            probe(out).streams.length,
            stream.codec_name,
            stream.channels,
          ];
        }),
        [
          [1, 'aac', 2],
          [1, 'aac', 6],
          [1, 'opus', 2],
        ],
      );
      for (const out of all.outs) {
        assert.ok(Math.abs(Number(probe(out).format.duration) - 2) < 0.2, out);
      }
      assert.match(
        all.note ?? '',
        /Commentary\) was AC-3, so it was saved as M4A/,
      );
      // What each result's card says of it, read from the file: Opus keeps
      // no bitrate on its stream, so it is the file's.
      for (const out of all.outs) {
        const info = await audioFileInfo(vendorFfprobe, out);
        assert.equal(info.tracks.length, 1, out);
        assert.ok((info.tracks[0].bitrate ?? 0) > 0, `bitrate of ${out}`);
        assert.equal(info.tracks[0].sampleRate, 48_000, out);
        assert.ok((info.size ?? 0) > 0, `size of ${out}`);
        assert.ok(Math.abs((info.duration ?? 0) - 2) < 0.2, out);
      }
      assert.deepEqual(
        (
          await Promise.all(
            all.outs.map((out) => audioFileInfo(vendorFfprobe, out)),
          )
        ).map((info) => [info.tracks[0].codec, info.tracks[0].channels]),
        [
          ['aac', 2],
          ['aac', 6],
          ['opus', 2],
        ],
      );

      // Some of them, as MP3: the 5.1 track mixed to stereo, as MP3 holds.
      const some = await extract(film, {
        tracks: '1,2',
        format: 'MP3',
        bitrate: '128 kbps',
      });
      assert.equal(some.status, 'done', some.error ?? '');
      assert.deepEqual(some.outputs, [
        'film - English (Commentary).mp3',
        'film - Spanish.mp3',
      ]);
      assert.deepEqual(
        some.outs.map((out) => [
          probe(out).streams[0].codec_name,
          probe(out).streams[0].channels,
        ]),
        [
          ['mp3', 2],
          ['mp3', 2],
        ],
      );

      // Every other format, on a video with one track: named after the
      // video alone.
      for (const [format, ext, codec] of [
        ['M4A', 'm4a', 'aac'],
        ['WAV', 'wav', 'pcm_s16le'],
        ['FLAC', 'flac', 'flac'],
        ['OGG', 'ogg', 'vorbis'],
      ]) {
        const one = await extract(clip, { tracks: '0', format });
        assert.equal(one.status, 'done', one.error ?? '');
        assert.equal(one.outputs[0], `clip.${ext}`);
        assert.equal(probe(one.outs[0]).streams[0].codec_name, codec);
        // Every type's card has a bitrate, FLAC's from the file.
        assert.ok(
          ((await audioFileInfo(vendorFfprobe, one.outs[0])).tracks[0]
            .bitrate ?? 0) > 0,
          format,
        );
        for (const name of one.outputs) rmSync(path.join(outDir(), name));
        made.splice(made.indexOf(one.outputs[0]), 1);
      }

      // A camera's big-endian PCM is copied into an AIFF.
      const cam = await extract(camera, { tracks: '0', format: 'Original' });
      assert.equal(cam.status, 'done', cam.error ?? '');
      assert.deepEqual(cam.outputs, ['camera.aiff']);
      assert.equal(probe(cam.outs[0]).streams[0].codec_name, 'pcm_s16be');

      // Tracks picked on another file: the ones there are kept, and the
      // note says the rest weren't; none there fails.
      const stale = await extract(clip, { tracks: '0,3', format: 'Original' });
      assert.equal(stale.status, 'done', stale.error ?? '');
      assert.match(stale.note ?? '', /1 picked track isn’t in this video/);
      const gone = await extract(clip, { tracks: '4', format: 'Original' });
      assert.equal(gone.status, 'failed');
      assert.match(gone.error ?? '', /aren't in this video/);
      const none = await extract(clip, { tracks: '', format: 'Original' });
      assert.equal(none.status, 'failed');
      assert.match(none.error ?? '', /Pick at least one track/);
      const mute = await extract(silent, { tracks: '0' });
      assert.equal(mute.status, 'failed');
      assert.match(mute.error ?? '', /no sound to extract/);

      // An iPhone's HEVC video: the picture is never decoded, so its sound
      // comes out though Offlane has no HEVC decoder.
      const iphone = path.join(dir, 'iphone.mov');
      const hevc = spawnSync(vendorFfmpeg, [
        '-hide_banner',
        '-y',
        ...picture,
        ...tone(440),
        '-c:v',
        'hevc_videotoolbox',
        '-tag:v',
        'hvc1',
        '-c:a',
        'aac',
        '-shortest',
        iphone,
      ]);
      if (hevc.status === 0) {
        const phone = await extract(iphone, {
          tracks: '0',
          format: 'Original',
        });
        assert.equal(phone.status, 'done', phone.error ?? '');
        assert.deepEqual(phone.outputs, ['iphone.m4a']);
        const mp3 = await extract(iphone, { tracks: '0', format: 'MP3' });
        assert.equal(mp3.status, 'done', mp3.error ?? '');
      } else {
        console.log('    (no HEVC encoder here: the HEVC case was skipped)');
      }

      // One track heard alone, as the picker plays it: an audio copy with
      // no picture, even of the AC-3 commentary.
      const player = new Player({
        getFfmpeg: () => ({ ffmpeg: vendorFfmpeg, ffprobe: vendorFfprobe }),
        cacheDir: path.join(dir, 'player-cache'),
        onProgress: () => {},
      });
      const heard = await player.prepare('pick-audio-a1', film, 1, {}, true);
      const servedFile = (
        player as unknown as { served: Map<string, string> }
      ).served.get('pick-audio-a1')!;
      const heardProbe = probe(servedFile);
      assert.deepEqual(
        heardProbe.streams.map((stream) => stream.codec_type),
        ['audio'],
      );
      assert.equal(heardProbe.streams[0].codec_name, 'aac');
      assert.match(heard.url, /^media:\/\/job\/pick-audio-a1\?/);

      for (const name of made)
        rmSync(path.join(outDir(), name), { force: true });
    },
  );
  test(
    'Convert Audio makes every format, keeping what each can hold',
    { skip: !hasEngine && 'no vendor binaries' },
    async () => {
      const dir = path.join(tmp, 'convert-audio');
      await fs.mkdir(dir, { recursive: true });
      const art = path.join(dir, 'cover.png');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'color=red:size=64x64',
        '-frames:v',
        '1',
        art,
      ]);
      // A studio master: 96 kHz, 5.1, 24-bit FLAC, with cover art and tags.
      const master = path.join(dir, 'master.flac');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=96000:duration=2',
        '-i',
        art,
        '-filter_complex',
        '[0]aformat=channel_layouts=5.1[a]',
        '-map',
        '[a]',
        '-map',
        '1',
        '-c:a',
        'flac',
        '-sample_fmt',
        's32',
        '-bits_per_raw_sample',
        '24',
        '-c:v',
        'copy',
        '-disposition:v',
        'attached_pic',
        '-metadata',
        'title=Master',
        '-metadata',
        'artist=Band',
        '-metadata',
        'album=Live',
        master,
      ]);
      // A 128 kbps mono MP3.
      const song = path.join(dir, 'song.mp3');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=44100:duration=2',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        song,
      ]);
      // An Ogg, which keeps its tags on the sound, not the file.
      const ogg = path.join(dir, 'tune.ogg');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2',
        '-c:a',
        'libvorbis',
        '-metadata',
        'title=Tune',
        ogg,
      ]);
      // A float WAV, from a DAW.
      const float = path.join(dir, 'mix.wav');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2',
        '-c:a',
        'pcm_f32le',
        float,
      ]);
      const silent = path.join(dir, 'silent.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=160x120:rate=10',
        '-c:v',
        'mpeg4',
        silent,
      ]);

      type Probed = {
        format: { bit_rate?: string; tags?: { title?: string } };
        streams: {
          codec_type: string;
          codec_name: string;
          sample_rate?: string;
          channels?: number;
          bits_per_raw_sample?: string;
          bits_per_sample?: number;
          tags?: { title?: string };
          disposition?: { attached_pic?: number };
        }[];
      };
      const probe = (file: string) =>
        JSON.parse(
          spawnSync(vendorFfprobe, [
            '-v',
            'error',
            '-show_entries',
            'format=bit_rate:format_tags=title:stream=codec_type,codec_name,sample_rate,channels,bits_per_raw_sample,bits_per_sample:stream_tags=title:stream_disposition=attached_pic',
            '-of',
            'json',
            file,
          ]).stdout.toString(),
        ) as Probed;
      /** What a converted file holds, as one line to compare. */
      const describeOut = (file: string) => {
        const probed = probe(file);
        const sound = probed.streams.find((s) => s.codec_type === 'audio')!;
        const bits =
          Number(sound.bits_per_raw_sample) || sound.bits_per_sample || null;
        return {
          ext: path.extname(file),
          codec: sound.codec_name,
          rate: Number(sound.sample_rate),
          channels: sound.channels,
          bits,
          cover: probed.streams.some((s) => s.disposition?.attached_pic === 1),
          title: probed.format.tags?.title ?? sound.tags?.title ?? null,
        };
      };

      // What an added file's row says of it: its tags (FLAC's, in capitals;
      // an Ogg's, on its sound), and 24 bits for lossless sound only.
      const masterInfo = await audioFileInfo(vendorFfprobe, master);
      assert.deepEqual(soundDetails('flac', masterInfo).slice(0, 4), [
        'FLAC',
        '5.1',
        '96 kHz',
        '24-bit',
      ]);
      assert.match(soundDetails('flac', masterInfo)[4], /^\d+ kbps$/);
      assert.equal(tagLine(masterInfo), 'Band – Master · Live');
      const songInfo = await audioFileInfo(vendorFfprobe, song);
      assert.deepEqual(soundDetails('mp3', songInfo), [
        'MP3',
        'Mono',
        '44.1 kHz',
        '128 kbps',
      ]);
      assert.equal(tagLine(songInfo), null);
      assert.ok(Math.abs((songInfo.duration ?? 0) - 2) < 0.1);
      assert.equal(tagLine(await audioFileInfo(vendorFfprobe, ogg)), 'Tune');
      assert.deepEqual(
        soundDetails('wav', await audioFileInfo(vendorFfprobe, float)).slice(
          0,
          4,
        ),
        ['WAV', 'PCM', 'Mono', '44.1 kHz'],
      );

      const tools = queue({ 'convert-audio': convertAudio });
      const convert = async (file: string, values: Record<string, unknown>) => {
        const [job] = tools.run('convert-audio', {
          files: [file],
          links: [],
          values,
        });
        const done = await settled(tools, job.id);
        const out = done.outputs[0] ? path.join(outDir(), done.outputs[0]) : '';
        const info = out && done.status === 'done' ? describeOut(out) : null;
        // Each is read and gone, so two .m4a never share a name.
        for (const name of done.outputs)
          rmSync(path.join(outDir(), name), { force: true });
        return { ...done, info };
      };

      // The master, in every format: MP3 and M4A brought within what they
      // hold, the rest keeping 96 kHz 5.1 and the lossless ones 24 bits;
      // cover art wherever the format keeps it; the title everywhere.
      const expected = {
        MP3: ['.mp3', 'mp3', 48_000, 2, null, true],
        M4A: ['.m4a', 'aac', 48_000, 6, null, true],
        WAV: ['.wav', 'pcm_s24le', 96_000, 6, 24, false],
        FLAC: ['.flac', 'flac', 96_000, 6, 24, true],
        OGG: ['.ogg', 'vorbis', 96_000, 6, null, false],
        Opus: ['.opus', 'opus', 48_000, 6, null, false],
        AIFF: ['.aiff', 'pcm_s24be', 96_000, 6, 24, true],
        ALAC: ['.m4a', 'alac', 96_000, 6, 24, true],
      } as const;
      const notes: Record<string, string | undefined> = {};
      for (const [
        format,
        [ext, codec, rate, channels, bits, cover],
      ] of Object.entries(expected)) {
        const done = await convert(master, { format, bitrate: '192 kbps' });
        assert.equal(done.status, 'done', `${format}: ${done.error ?? ''}`);
        assert.deepEqual(
          done.info,
          { ext, codec, rate, channels, bits, cover, title: 'Master' },
          format,
        );
        notes[format] = done.note;
      }
      assert.equal(
        notes.MP3,
        'Mixed to stereo and saved at 48 kHz, the most MP3 holds.',
      );
      assert.equal(notes.M4A, 'Saved at 48 kHz, the most M4A holds.');
      // Opus is always 48 kHz, so it says nothing of it.
      for (const format of ['WAV', 'FLAC', 'OGG', 'Opus', 'AIFF', 'ALAC']) {
        assert.equal(notes[format], undefined, format);
      }

      // A lossy MP3 made lossless says it is no better, only bigger; made
      // 320 kbps, that it's no better than its 128.
      const wav = await convert(song, { format: 'WAV' });
      assert.equal(wav.info?.codec, 'pcm_s16le');
      assert.match(wav.note ?? '', /MP3 had already left some sound out/);
      const up = await convert(song, { format: 'MP3', bitrate: '320 kbps' });
      assert.match(up.note ?? '', /was 128 kbps, so 320 kbps makes it bigger/);
      // Same as File keeps its 128 kbps, and says nothing.
      const same = await convert(song, {
        format: 'M4A',
        bitrate: 'Same as File',
      });
      assert.equal(same.status, 'done', same.error ?? '');
      assert.equal(same.note, undefined);
      // 320 kbps in mono: Vorbis and Opus still make it.
      for (const format of ['OGG', 'Opus']) {
        const mono = await convert(song, { format, bitrate: '320 kbps' });
        assert.equal(mono.status, 'done', `${format}: ${mono.error ?? ''}`);
        assert.equal(mono.info?.channels, 1, format);
      }

      // An Ogg's title, kept on its sound, reaches the MP3.
      const fromOgg = await convert(ogg, { format: 'MP3' });
      assert.equal(fromOgg.info?.title, 'Tune');

      // Float stays float in WAV and AIFF; FLAC holds 24 bits.
      assert.equal(
        (await convert(float, { format: 'WAV' })).info?.codec,
        'pcm_f32le',
      );
      assert.equal(
        (await convert(float, { format: 'AIFF' })).info?.codec,
        'pcm_f32be',
      );
      assert.equal((await convert(float, { format: 'FLAC' })).info?.bits, 24);

      // No sound fails with why.
      const mute = await convert(silent, { format: 'MP3' });
      assert.equal(mute.status, 'failed');
      assert.match(mute.error ?? '', /no sound to convert/);

      // Cancelled, it leaves nothing behind.
      const long = path.join(dir, 'long.wav');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'anoisesrc=duration=600:sample_rate=44100',
        '-c:a',
        'pcm_s16le',
        long,
      ]);
      const [slow] = tools.run('convert-audio', {
        files: [long],
        links: [],
        values: { format: 'MP3', bitrate: '320 kbps' },
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      tools.cancel(slow.id);
      const cancelled = await settled(tools, slow.id);
      assert.equal(cancelled.status, 'cancelled');
      assert.ok(!existsSync(path.join(outDir(), 'long.mp3')));
    },
  );
});

const vendorFfmpeg = path.join(
  bundledBinDir,
  process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg',
);
const vendorFfprobe = path.join(
  bundledBinDir,
  process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
);

/** Runs vendor/'s ffmpeg quietly; throws with its error output if it fails. */
function ffmpegOk(args: string[]) {
  const result = spawnSync(vendorFfmpeg, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-y',
    ...args,
  ]);
  assert.equal(result.status, 0, String(result.stderr));
  return result.stdout;
}

/** A path as FFmpeg's filter syntax needs it: forward slashes, with `:`,
 *  `'` and `\` escaped. */
const filterPath = (file: string) =>
  file.replaceAll('\\', '/').replace(/[:'\\]/g, '\\$&');

// The encoders and filters the video and audio tools rely on, checked in
// vendor/'s Media toolkit build: our own (scripts/build-ffmpeg-lgpl-mac.sh).
// macOS only for now. Windows and Linux still use BtbN's builds, which have
// an HEVC decoder, until our own build replaces them.
describe(
  'media toolkit features',
  {
    skip:
      (process.platform !== 'darwin' && 'macOS only for now') ||
      (!existsSync(vendorFfmpeg) && 'no vendor ffmpeg'),
  },
  () => {
    test('is the LGPL build', () => {
      const config = ffmpegOk(['-buildconf']).toString();
      assert.doesNotMatch(config, /--enable-(gpl|nonfree)\b/);
    });

    // HEVC and its successor VVC are covered by patent pools, so Offlane
    // ships no decoder or encoder of its own for them. The operating
    // system's (VideoToolbox, Media Foundation) are the system's, not ours.
    test('ships no HEVC or VVC decoder and no x265', () => {
      const decoders = ffmpegOk(['-decoders']).toString();
      assert.doesNotMatch(decoders, /^ V.{5} (hevc|vvc) /m);
      const encoders = ffmpegOk(['-encoders']).toString();
      assert.doesNotMatch(encoders, /libx265|libkvazaar|libvvenc/);
    });

    test(
      "still reads an HEVC file's details (made by macOS's own encoder)",
      { skip: process.platform !== 'darwin' && 'macOS only' },
      () => {
        const hevc = path.join(tmp, 'features-hevc.mp4');
        ffmpegOk([
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=2:size=320x240:rate=25',
          '-c:v',
          'hevc_videotoolbox',
          '-tag:v',
          'hvc1',
          hevc,
        ]);
        const probe = spawnSync(vendorFfprobe, [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_name:format=duration',
          '-of',
          'default=noprint_wrappers=1',
          hevc,
        ]);
        const details = probe.stdout.toString();
        assert.match(details, /codec_name=hevc/);
        const duration = Number(/duration=([\d.]+)/.exec(details)?.[1]);
        assert.ok(Math.abs(duration - 2) < 0.2, details);
        // Copying the stream needs no decoder, so Mute works on it.
        ffmpegOk([
          '-i',
          hevc,
          '-map',
          '0:v',
          '-c:v',
          'copy',
          '-an',
          path.join(tmp, 'features-hevc-muted.mp4'),
        ]);
      },
    );

    const encoders: {
      encoder: string;
      codec: string;
      file: string;
      input: string[];
      args: string[];
      tools: string;
    }[] = [
      {
        encoder: 'libmp3lame',
        codec: 'mp3',
        file: 'tone.mp3',
        input: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'],
        args: ['-b:a', '128k'],
        tools: 'MP3 in Convert, Extract, Trim and Record Audio',
      },
      {
        encoder: 'libvorbis',
        codec: 'vorbis',
        file: 'tone.ogg',
        input: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'],
        args: ['-b:a', '128k'],
        tools: 'OGG in Convert, Extract and Trim Audio',
      },
      {
        encoder: 'libopus',
        codec: 'opus',
        file: 'tone.webm',
        input: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'],
        args: ['-b:a', '96k'],
        tools: 'WebM audio in Convert Video',
      },
      {
        encoder: 'libvpx-vp9',
        codec: 'vp9',
        file: 'bars.webm',
        input: ['-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x120:rate=10'],
        args: ['-deadline', 'realtime', '-cpu-used', '8', '-b:v', '200k'],
        tools: 'WebM video in Convert Video',
      },
    ];
    for (const { encoder, codec, file, input, args, tools } of encoders) {
      test(`encodes with ${encoder} (${tools})`, () => {
        const output = path.join(tmp, `features-${file}`);
        ffmpegOk([...input, '-c', encoder, ...args, output]);
        const probe = spawnSync(vendorFfprobe, [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_name',
          '-of',
          'csv=p=0',
          output,
        ]);
        assert.equal(probe.stdout.toString().trim(), codec);
      });
    }

    test('draws subtitles with libass (Burn In Subtitles)', async () => {
      const srt = path.join(tmp, 'features-subtitles.srt');
      await fs.writeFile(
        srt,
        '1\n00:00:00,000 --> 00:00:02,000\nHello from Offlane\n',
      );
      // One grey frame from a black picture, with and without the
      // subtitle: only the subtitled one has light pixels.
      const frame = (filter: string) =>
        ffmpegOk([
          '-f',
          'lavfi',
          '-i',
          'color=black:size=320x240:duration=1',
          '-vf',
          `${filter}format=gray`,
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-',
        ]);
      const plain = frame('');
      const subtitled = frame(`subtitles=filename=${filterPath(srt)},`);
      assert.equal(subtitled.length, 320 * 240);
      assert.ok(plain.every((value) => value < 32));
      assert.ok(
        subtitled.filter((value) => value > 128).length > 100,
        'the subtitle was drawn',
      );
    });
  },
);

// The helpers handlers share (src/tools/backend.ts), on vendor/'s FFmpeg.
describe(
  'handler helpers',
  {
    skip:
      (process.platform !== 'darwin' && 'macOS only for now') ||
      (!existsSync(vendorFfmpeg) && 'no vendor ffmpeg'),
  },
  () => {
    /** Just enough of a job's context for the helpers. */
    const context = {
      ffmpeg: () => ({ ffmpeg: vendorFfmpeg, ffprobe: vendorFfprobe }),
      run: runProgram,
      signal: new AbortController().signal,
    } as unknown as HandlerContext<unknown>;
    const helperFile = (name: string) => path.join(tmp, `helpers-${name}`);

    before(() => {
      // A landscape clip with sound, the same clip tagged as a portrait
      // phone video, a silent clip, and an MP3 with cover art.
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=2:size=320x240:rate=30',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2:sample_rate=48000',
        '-c:v',
        'mpeg4',
        '-b:v',
        '500k',
        '-c:a',
        'aac',
        '-ac',
        '2',
        '-shortest',
        helperFile('clip.mp4'),
      ]);
      ffmpegOk([
        '-display_rotation',
        '90',
        '-i',
        helperFile('clip.mp4'),
        '-c',
        'copy',
        helperFile('portrait.mp4'),
      ]);
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=160x120:rate=25',
        '-c:v',
        'mpeg4',
        helperFile('silent.mp4'),
      ]);
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'sine=duration=1',
        '-f',
        'lavfi',
        '-i',
        'color=red:size=64x64:duration=1',
        '-map',
        '0',
        '-map',
        '1',
        '-frames:v',
        '1',
        '-c:a',
        'libmp3lame',
        '-c:v',
        'mjpeg',
        '-disposition:v',
        'attached_pic',
        helperFile('cover.mp3'),
      ]);
    });

    test('probeMedia reads the streams', async () => {
      const media = await probeMedia(context, helperFile('clip.mp4'));
      assert.ok(Math.abs((media.duration ?? 0) - 2) < 0.1);
      assert.equal(media.video?.codec, 'mpeg4');
      assert.equal(media.video?.width, 320);
      assert.equal(media.video?.height, 240);
      assert.equal(media.video?.rotation, 0);
      assert.equal(media.video?.fps, 30);
      assert.ok((media.video?.bitrate ?? 0) > 100_000);
      assert.equal(media.audio?.codec, 'aac');
      assert.equal(media.audio?.sampleRate, 48000);
      assert.equal(media.audio?.channels, 2);
    });

    test('probeMedia gives a phone video its size as seen', async () => {
      const media = await probeMedia(context, helperFile('portrait.mp4'));
      assert.equal(media.video?.rotation, 90);
      assert.equal(media.video?.width, 240);
      assert.equal(media.video?.height, 320);
    });

    test('probeMedia: no audio, and cover art is not a video', async () => {
      const silent = await probeMedia(context, helperFile('silent.mp4'));
      assert.equal(silent.audio, null);
      assert.ok(silent.video);
      const song = await probeMedia(context, helperFile('cover.mp3'));
      assert.equal(song.video, null);
      assert.equal(song.audio?.codec, 'mp3');
    });

    test("probeMedia says why it can't read a file", async () => {
      await fs.writeFile(helperFile('not-media.mp4'), 'not a video');
      await assert.rejects(probeMedia(context, helperFile('not-media.mp4')));
    });

    test('h264Args makes a playable H.264 MP4', async () => {
      const output = helperFile('h264.mp4');
      ffmpegOk([
        '-i',
        helperFile('clip.mp4'),
        ...(await h264Args(context, 800_000)),
        output,
      ]);
      const media = await probeMedia(context, output);
      assert.equal(media.video?.codec, 'h264');
      assert.equal(media.audio?.codec, 'aac');
    });

    test('audioArgs makes every audio format', async () => {
      const codecs: Record<string, string> = {
        MP3: 'mp3',
        M4A: 'aac',
        WAV: 'pcm_s16le',
        FLAC: 'flac',
        OGG: 'vorbis',
        Opus: 'opus',
        AIFF: 'pcm_s16be',
        ALAC: 'alac',
      };
      for (const format of audioFormats) {
        const { ext, args } = await audioArgs(context, format, 128);
        const output = helperFile(`audio.${ext}`);
        ffmpegOk(['-i', helperFile('clip.mp4'), '-vn', ...args, output]);
        const media = await probeMedia(context, output);
        assert.equal(media.audio?.codec, codecs[format], format);
      }
      await assert.rejects(audioArgs(context, 'WMA'), /can't make WMA/);
      // Given the sound, each keeps within what it holds: MP3 stereo at up
      // to 48 kHz; WAV and AIFF keep 24 bits, and float stays float.
      const hiRes = {
        sampleRate: 96_000,
        channels: 6,
        codec: 'flac',
        bits: 24,
      };
      const mp3 = await audioArgs(context, 'MP3', 192, hiRes);
      assert.deepEqual(mp3.fitted, { sampleRate: 48_000, channels: 2 });
      assert.deepEqual(mp3.args.slice(-4), ['-ar', '48000', '-ac', '2']);
      assert.deepEqual((await audioArgs(context, 'FLAC', 0, hiRes)).fitted, {});
      assert.ok(
        (await audioArgs(context, 'WAV', 0, hiRes)).args.includes('pcm_s24le'),
      );
      assert.ok(
        (await audioArgs(context, 'AIFF', 0, hiRes)).args.includes('pcm_s24be'),
      );
      const float = {
        sampleRate: 44_100,
        channels: 2,
        codec: 'pcm_f32le',
        bits: 32,
      };
      assert.ok(
        (await audioArgs(context, 'WAV', 0, float)).args.includes('pcm_f32le'),
      );
      // A lossy source's bits mean nothing: 16-bit.
      const lossy = { sampleRate: 44_100, channels: 2, codec: 'mp3', bits: 32 };
      assert.ok(
        (await audioArgs(context, 'WAV', 0, lossy)).args.includes('pcm_s16le'),
      );
      // Opus takes up to 256 kbps a channel.
      const mono = { sampleRate: 44_100, channels: 1 };
      assert.ok(
        (await audioArgs(context, 'Opus', 320, mono)).args.includes('256k'),
      );
      // Vorbis is given a quality, for about the bitrate in stereo.
      assert.deepEqual(
        [64, 128, 192, 256, 320, 400].map(vorbisQuality),
        [0, 4, 6, 8, 9, 9],
      );
      assert.equal(vorbisQuality(144), 4.5);
    });

    test('videoArgs makes every video format', async () => {
      const codecs: Record<string, [string, string]> = {
        MP4: ['h264', 'aac'],
        MOV: ['h264', 'aac'],
        WebM: ['vp9', 'opus'],
        MKV: ['mpeg4', 'aac'],
        AVI: ['mpeg4', 'mp3'],
      };
      for (const format of videoFormats) {
        const { ext, args } = await videoArgs(context, format, 500_000);
        const output = helperFile(`video.${ext}`);
        ffmpegOk(['-i', helperFile('clip.mp4'), ...args, output]);
        const media = await probeMedia(context, output);
        assert.deepEqual(
          [media.video?.codec, media.audio?.codec],
          codecs[format],
          format,
        );
      }
    });

    test('times are shown and typed as minutes and seconds', () => {
      assert.equal(clock(0), '0:00.00');
      assert.equal(clock(65.25), '1:05.25');
      assert.equal(clock(3725.5), '1:02:05.50');
      assert.equal(parseClock('1:05.25'), 65.25);
      assert.equal(parseClock(' 1:02:05 '), 3725);
      assert.equal(parseClock('65.5'), 65.5);
      assert.equal(parseClock('12s'), 12);
      assert.equal(parseClock('.5'), 0.5);
      assert.equal(parseClock(clock(487.37)), 487.37);
      for (const bad of ['', 'abc', '1:75', '1::2', '-3', '1:2:3:4']) {
        assert.equal(parseClock(bad), null, bad);
      }
    });

    test('timeRange keeps the part asked for', () => {
      assert.deepEqual(timeRange({ start: 1, end: 3 }, 10), {
        start: 1,
        length: 2,
        inputArgs: ['-ss', '1', '-t', '2'],
      });
      // End is capped at the length.
      assert.equal(timeRange({ start: 4, end: 30 }, 10).length, 6);
      assert.equal(timeRange({ start: 0, end: 5 }, null).length, 5);
      assert.throws(
        () => timeRange({ start: 3, end: 3 }, 10),
        /End must be after Start/,
      );
      assert.throws(
        () => timeRange({ start: -1, end: 3 }, 10),
        /before the beginning/,
      );
      assert.throws(
        () => timeRange({ start: 12, end: 20 }, 10),
        /Start is after the end of the file, which is 10 s long/,
      );
    });

    test('a timeRange cut is the right length', async () => {
      const { inputArgs, length } = timeRange({ start: 0.5, end: 1.5 }, 2);
      const output = helperFile('cut.mp4');
      ffmpegOk([
        ...inputArgs,
        '-i',
        helperFile('clip.mp4'),
        ...(await h264Args(context, 500_000)),
        output,
      ]);
      const media = await probeMedia(context, output);
      assert.ok(
        Math.abs((media.duration ?? 0) - length) < 0.1,
        String(media.duration),
      );
    });
  },
);

describe(
  'player tracks',
  {
    skip:
      (process.platform !== 'darwin' && 'macOS only for now') ||
      (!existsSync(vendorFfmpeg) && 'no vendor ffmpeg'),
  },
  () => {
    let dir = '';
    let player: Player;
    before(() => {
      dir = path.join(tmp, 'player');
      player = new Player({
        getFfmpeg: () => ({ ffmpeg: vendorFfmpeg, ffprobe: vendorFfprobe }),
        cacheDir: path.join(dir, 'cache'),
        onProgress: () => {},
      });
    });
    const languagesOf = (file: string) =>
      spawnSync(vendorFfprobe, [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream_tags=language',
        '-of',
        'csv=p=0',
        file,
      ])
        .stdout.toString()
        .trim()
        .split('\n');
    /** The file a media:// URL serves, read through the player. */
    const served = async (url: string) =>
      Buffer.from(await (await player.handle(new Request(url))).arrayBuffer());

    test('a dubbed download plays either track, with its subtitles', async () => {
      await fs.mkdir(dir, { recursive: true });
      const srt = path.join(dir, 'captions.srt');
      await fs.writeFile(srt, '1\n00:00:00,000 --> 00:00:01,500\nHola\n');
      // As a download with a dub chosen is saved: the dub first, then the
      // original, and Spanish subtitles.
      const file = path.join(dir, 'dubbed.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=2:size=320x240:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=300:duration=2',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=600:duration=2',
        '-i',
        srt,
        '-map',
        '0',
        '-map',
        '1',
        '-map',
        '2',
        '-map',
        '3',
        '-c:v',
        'h264_videotoolbox',
        '-c:a',
        'aac',
        '-c:s',
        'mov_text',
        '-metadata:s:a:0',
        'language=spa',
        '-metadata:s:a:1',
        'language=eng',
        '-metadata:s:s:0',
        'language=spa',
        file,
      ]);
      const hints = { languages: ['es', 'en'], original: 'en' };

      const first = await player.prepare('dub', file, 0, hints);
      assert.deepEqual(first.audioTracks, [
        { label: 'Spanish', original: false },
        { label: 'English', original: true },
      ]);
      assert.equal(first.audioTrack, 0);
      assert.equal(first.subtitles.length, 1);
      assert.equal(first.subtitles[0].label, 'Spanish');
      assert.equal(first.subtitles[0].language, 'es');
      assert.match(first.subtitles[0].vtt, /^WEBVTT[\s\S]*Hola/);

      // Each track is a copy with only that audio, so Chromium plays it.
      const firstCopy = path.join(dir, 'first.mp4');
      await fs.writeFile(firstCopy, await served(first.url));
      assert.deepEqual(languagesOf(firstCopy), ['spa']);
      const second = await player.prepare('dub', file, 1, hints);
      assert.equal(second.audioTrack, 1);
      assert.notEqual(second.url, first.url);
      const secondCopy = path.join(dir, 'second.mp4');
      await fs.writeFile(secondCopy, await served(second.url));
      assert.deepEqual(languagesOf(secondCopy), ['eng']);
    });

    test('a plain download plays as it is, with no tracks to choose', async () => {
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, 'plain.mp4');
      ffmpegOk([
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=160x120:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=duration=1',
        '-c:v',
        'h264_videotoolbox',
        '-c:a',
        'aac',
        '-shortest',
        file,
      ]);
      const source = await player.prepare('plain', file);
      assert.equal(source.prepared, 'direct');
      assert.deepEqual(source.audioTracks, []);
      assert.deepEqual(source.subtitles, []);
    });
  },
);

describe('sessions', () => {
  test('only a change to its state moves a session in History', async () => {
    const store = new SessionStore(path.join(tmp, 'sessions-order.db'));
    const input = {
      id: 'one',
      toolId: 'download-video',
      title: 'A video',
      summary: '',
      meta: {},
      state: JSON.stringify({ link: 'https://example.com/a' }),
    };
    const first = store.save(input);
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Opened again: the page saves what it was opened with, with how its
    // run ended and a new picture.
    const reopened = store.save({
      ...input,
      meta: { thumbnail: 'data:image/jpeg;base64,AA==', jobs: { j: 'done' } },
    });
    assert.equal(reopened.updatedAt, first.updatedAt);
    assert.deepEqual(reopened.meta.jobs, { j: 'done' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Worked on: its state changes.
    const changed = store.save({
      ...input,
      state: JSON.stringify({ link: 'https://example.com/b' }),
    });
    assert.ok(changed.updatedAt > first.updatedAt);
    assert.equal(changed.createdAt, first.createdAt);
    store.close();
  });
});

// The image tools, run through the queue as the app runs them, on pictures
// made here. The work is done in this process, as the worker would do it,
// with macOS's own sips for HEIC where there is one (on a Mac).
describe('image tools', () => {
  type Images = {
    sharp: typeof import('sharp').default;
    work: typeof import('../main/images/work');
    pool: typeof import('../main/images/pool');
    os: typeof import('../main/images/os-image');
    exif: typeof import('../main/images/exif');
  };
  let images: Images;
  const handlers = new Map<string, ToolHandler>();
  const outDir = () => path.join(tmp, 'image-out');
  const inDir = () => path.join(tmp, 'image-in');
  const sips = () => images.os.sipsImage();

  before(async () => {
    images = {
      sharp: (await import('sharp')).default,
      work: await import('../main/images/work'),
      pool: await import('../main/images/pool'),
      os: await import('../main/images/os-image'),
      exif: await import('../main/images/exif'),
    };
    for (const id of [
      'convert-images',
      'resize-images',
      'compress-images',
      'rotate-images',
      'remove-metadata',
    ]) {
      const handler = await import(`../tools/images/${id}/handler.ts`).catch(
        () => null,
      );
      if (handler?.default) handlers.set(id, handler.default);
    }
    images.pool.setImageRunner({
      run: (job, { signal, onProgress }) =>
        images.work.processImage(job, {
          os: sips(),
          signal,
          progress: onProgress,
        }),
    });
    await fs.mkdir(outDir(), { recursive: true });
    await fs.mkdir(inDir(), { recursive: true });
  });
  after(() => images.pool.setImageRunner(null));

  /** A picture file, made by sharp. */
  const picture = async (
    name: string,
    make: (sharp: Images['sharp']) => Promise<Buffer>,
  ) => {
    const file = path.join(inDir(), name);
    await fs.writeFile(file, await make(images.sharp));
    return file;
  };
  const solid = (
    sharp: Images['sharp'],
    width: number,
    height: number,
    background: string | { r: number; g: number; b: number; alpha: number },
  ) =>
    sharp({
      create: {
        width,
        height,
        channels: background instanceof Object ? 4 : 3,
        background,
      },
    });

  /** Runs a tool on files and waits for every job to end. */
  async function runTool(
    toolId: string,
    files: string[],
    values: Record<string, unknown> = {},
  ) {
    const queue = new ToolQueue({
      handlers,
      getFfmpeg: () => null,
      getOutputDir: outDir,
    });
    const jobs = queue.run(toolId, { files, links: [], values });
    const ended = await Promise.all(
      jobs.map(
        (job) =>
          new Promise<ReturnType<ToolQueue['list']>[number]>((resolve) => {
            const check = () => {
              const now = queue.list().find((one) => one.id === job.id)!;
              if (!['queued', 'running'].includes(now.status)) {
                queue.off('job-updated', check);
                resolve(now);
              }
            };
            queue.on('job-updated', check);
            check();
          }),
      ),
    );
    return { ended, outputs: (id: string) => queue.outputsOf(id) };
  }

  const meta = (file: string) => images.sharp(file, { pages: -1 }).metadata();
  const hash = async (file: string) =>
    createHash('sha256')
      .update(await fs.readFile(file))
      .digest('hex');
  /** No work folder is left in the save folder. */
  const noLeftovers = async () => {
    const left = (await fs.readdir(outDir())).filter((name) =>
      name.startsWith('.offlane-work-'),
    );
    assert.deepEqual(left, []);
  };

  test('Convert Images: into each format, the original untouched', async () => {
    const source = await picture('logo.png', (sharp) =>
      solid(sharp, 64, 48, { r: 200, g: 0, b: 0, alpha: 0.5 }).png().toBuffer(),
    );
    const before = await hash(source);
    const formats: [string, string][] = [
      ['JPEG', 'jpeg'],
      ['WebP', 'webp'],
      ['AVIF', 'heif'],
      ['TIFF', 'tiff'],
    ];
    for (const [format, read] of formats) {
      const { ended, outputs } = await runTool('convert-images', [source], {
        format,
      });
      const [job] = ended;
      assert.equal(job.status, 'done', `${format}: ${job.error}`);
      const [output] = outputs(job.id);
      assert.equal((await meta(output)).format, read, format);
      assert.equal(path.dirname(output), outDir());
    }
    // A JPEG has no transparency: white behind it, and said.
    const { ended } = await runTool('convert-images', [source], {
      format: 'JPEG',
    });
    assert.match(ended[0].note ?? '', /no transparency/);
    // Kept in WebP.
    const webp = await runTool('convert-images', [source], { format: 'WebP' });
    assert.ok((await meta(webp.outputs(webp.ended[0].id)[0])).hasAlpha);
    assert.equal(await hash(source), before);
    await noLeftovers();
  });

  test('Convert Images: a turned phone photo stays upright, with its colour profile', async () => {
    // Stored sideways, 400 × 300, with a tag saying to turn it a quarter.
    const source = await picture('phone.jpg', (sharp) =>
      solid(sharp, 400, 300, '#336699')
        .withIccProfile('p3')
        .withMetadata({ orientation: 6 })
        .jpeg()
        .toBuffer(),
    );
    const { ended, outputs } = await runTool('convert-images', [source], {
      format: 'PNG',
    });
    const made = await meta(outputs(ended[0].id)[0]);
    assert.equal(made.width, 300);
    assert.equal(made.height, 400);
    assert.ok((made.orientation ?? 1) === 1);
    assert.ok(made.icc, 'the colour profile is kept');
    // Resized by the width it is seen at.
    const resized = await runTool('resize-images', [source], {
      width: '1280 px',
    });
    assert.equal(resized.ended[0].status, 'done');
    assert.match(resized.ended[0].note ?? '', /Already 300 px wide/);
  });

  test('Convert Images: an animated GIF gives its first frame, and says so', async () => {
    const source = await picture('spin.gif', async (sharp) => {
      const frames = await Promise.all(
        ['#f00', '#0f0', '#00f'].map((colour) =>
          solid(sharp, 32, 16, colour).png().toBuffer(),
        ),
      );
      return sharp(frames, { join: { animated: true } })
        .gif({ delay: [100, 100, 100] })
        .toBuffer();
    });
    const png = await runTool('convert-images', [source], { format: 'PNG' });
    assert.match(png.ended[0].note ?? '', /Only the first frame was kept/);
    const first = await meta(png.outputs(png.ended[0].id)[0]);
    assert.equal(first.height, 16);
    // WebP keeps it moving.
    const webp = await runTool('convert-images', [source], { format: 'WebP' });
    assert.equal((await meta(webp.outputs(webp.ended[0].id)[0])).pages, 3);
    assert.equal(webp.ended[0].note, undefined);
  });

  test('Resize Images: to the width, keeping the shape', async () => {
    const source = await picture('wide.webp', (sharp) =>
      solid(sharp, 2000, 1000, '#0a0').webp().toBuffer(),
    );
    const { ended, outputs } = await runTool('resize-images', [source], {
      width: '640 px',
    });
    const [output] = outputs(ended[0].id);
    assert.match(path.basename(output), /^wide-resized\.webp$/);
    const made = await meta(output);
    assert.deepEqual(
      [made.format, made.width, made.height],
      ['webp', 640, 320],
    );
  });

  test('a damaged picture fails its own job, and the rest are made', async () => {
    const good = await picture('good.png', (sharp) =>
      solid(sharp, 20, 20, '#888').png().toBuffer(),
    );
    const whole = await picture('cut.jpg', (sharp) =>
      solid(sharp, 300, 300, '#888').jpeg().toBuffer(),
    );
    const bytes = await fs.readFile(whole);
    await fs.writeFile(whole, bytes.subarray(0, bytes.length / 3));
    const text = path.join(inDir(), 'notes.png');
    await fs.writeFile(text, 'not a picture');
    const { ended } = await runTool('convert-images', [good, whole, text], {
      format: 'WebP',
    });
    assert.deepEqual(
      ended.map((job) => job.status),
      ['done', 'failed', 'failed'],
    );
    assert.equal(ended[1].error, 'This image is damaged or incomplete.');
    assert.equal(ended[2].error, 'This file isn’t an image Offlane can read.');
    await noLeftovers();
  });

  test('Compress Images: a photo and a screenshot get smaller', async () => {
    const photo = await picture('holiday.jpg', (sharp) =>
      sharp({
        create: {
          width: 800,
          height: 600,
          channels: 3,
          background: '#6a8',
          noise: { type: 'gaussian', mean: 128, sigma: 20 },
        },
      })
        .withMetadata({ orientation: 6 })
        .withExif({ IFD0: { Make: 'Phone Maker' } })
        .jpeg({ quality: 100 })
        .toBuffer(),
    );
    const screenshot = await picture('screen.png', (sharp) =>
      solid(sharp, 600, 400, '#fff')
        .composite([
          {
            input: {
              create: {
                width: 300,
                height: 40,
                channels: 3,
                background: '#333',
              },
            },
            top: 20,
            left: 20,
          },
        ])
        .png({ compressionLevel: 0 })
        .toBuffer(),
    );
    const before = await hash(photo);
    const { ended, outputs } = await runTool(
      'compress-images',
      [photo, screenshot],
      { quality: 80 },
    );
    for (const [index, input] of [photo, screenshot].entries()) {
      const job = ended[index];
      assert.equal(job.status, 'done', String(job.error));
      const [output] = outputs(job.id);
      assert.ok(job.outputSize! < (await fs.stat(input)).size, input);
      // Same format in and out.
      assert.equal(path.extname(output), path.extname(input));
    }
    // Upright, with its details.
    const made = await meta(outputs(ended[0].id)[0]);
    assert.deepEqual([made.width, made.height], [600, 800]);
    assert.ok(
      made.exif && images.exif.listExif(made.exif)?.ifd0.includes(0x010f),
    );
    assert.equal(await hash(photo), before);
  });

  test('Compress Images: already as small as it gets saves nothing', async () => {
    const tiny = await picture('tiny.png', (sharp) =>
      solid(sharp, 16, 16, '#000')
        .png({ palette: true, compressionLevel: 9, effort: 10 })
        .toBuffer(),
    );
    const listed = await fs.readdir(outDir());
    const { ended, outputs } = await runTool('compress-images', [tiny]);
    const [job] = ended;
    assert.equal(job.status, 'done');
    assert.equal(job.note, 'Already as small as it gets.');
    assert.deepEqual(job.outputs, []);
    assert.equal(job.outputSize, undefined);
    assert.deepEqual(outputs(job.id), []);
    assert.deepEqual(await fs.readdir(outDir()), listed);
  });

  /** A phone photo: stored sideways, 400 × 300, tagged to be turned a
   *  quarter, with a wide-gamut colour profile, its camera, dates and where
   *  it was taken. */
  const phonePhoto = (name: string) =>
    picture(name, (sharp) =>
      sharp({
        create: { width: 400, height: 300, channels: 3, background: '#000' },
      })
        // Red down the left of the stored picture, which is its top as
        // it is seen.
        .composite([
          {
            input: {
              create: {
                width: 40,
                height: 300,
                channels: 3,
                background: '#f00',
              },
            },
            left: 0,
            top: 0,
          },
        ])
        .withIccProfile('p3')
        .withMetadata({ orientation: 6 })
        .withExif({
          IFD0: {
            Make: 'Phone Maker',
            Model: 'Phone 12',
            DateTime: '2024:07:01 10:00:00',
          },
          IFD2: { DateTimeOriginal: '2024:07:01 10:00:00' },
          IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' },
        })
        .jpeg({ quality: 95 })
        .toBuffer(),
    );
  /** The colour at a point of a picture, as it is seen. */
  const colourAt = async (file: string, x: number, y: number) => {
    const { data, info } = await images
      .sharp(file)
      .autoOrient()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const at = (y * info.width + x) * info.channels;
    return [data[at], data[at + 1], data[at + 2]];
  };
  const red = (rgb: number[]) => rgb[0] > 200 && rgb[1] < 60 && rgb[2] < 60;

  test('Rotate Images: turned from how it looks, then mirrored', async () => {
    const source = await phonePhoto('turn-me.jpg');
    // As seen: 300 × 400, red along the top.
    assert.ok(red(await colourAt(source, 150, 5)));
    const right = await runTool('rotate-images', [source], {
      rotate: '90° Right',
      flipHorizontally: false,
    });
    const [turned] = right.outputs(right.ended[0].id);
    assert.match(path.basename(turned), /^turn-me-rotated\.jpg$/);
    const made = await meta(turned);
    assert.deepEqual(
      [made.width, made.height, made.orientation ?? 1],
      [400, 300, 1],
    );
    // The top went to the right.
    assert.ok(red(await colourAt(turned, 395, 150)));
    assert.ok(made.icc, 'the colour profile is kept');
    // Mirrored too: the right comes back to the left.
    const flipped = await runTool('rotate-images', [source], {
      rotate: '90° Right',
      flipHorizontally: true,
    });
    assert.ok(
      red(await colourAt(flipped.outputs(flipped.ended[0].id)[0], 5, 150)),
    );
  });

  test('Rotate Images: an animation turns frame by frame, in order', async () => {
    const colours = ['#f00', '#0f0', '#00f'];
    const source = await picture('turn.gif', async (sharp) => {
      const frames = await Promise.all(
        colours.map((colour) => solid(sharp, 32, 16, colour).png().toBuffer()),
      );
      return sharp(frames, { join: { animated: true } })
        .gif({ delay: [100, 200, 300], loop: 2 })
        .toBuffer();
    });
    const { ended, outputs } = await runTool('rotate-images', [source], {
      rotate: '90° Left',
    });
    assert.equal(ended[0].status, 'done', String(ended[0].error));
    const [output] = outputs(ended[0].id);
    const made = await meta(output);
    assert.deepEqual(
      [made.pages, made.width, made.pageHeight, made.delay, made.loop],
      [3, 16, 32, [100, 200, 300], 2],
    );
    const first = await images.sharp(output, { page: 0 }).raw().toBuffer();
    const last = await images.sharp(output, { page: 2 }).raw().toBuffer();
    assert.ok(first[0] > 200 && first[1] < 60, 'red first');
    assert.ok(last[2] > 200 && last[0] < 60, 'blue last');
  });

  test('Remove Metadata: no location, camera or dates left; looks the same', async () => {
    const source = await phonePhoto('private.jpg');
    const { ended, outputs } = await runTool('remove-metadata', [source]);
    assert.equal(ended[0].status, 'done', String(ended[0].error));
    const [output] = outputs(ended[0].id);
    assert.match(path.basename(output), /^private-clean\.jpg$/);
    const made = await meta(output);
    const left = made.exif ? images.exif.listExif(made.exif) : null;
    assert.ok(!left?.gps.length && !left?.ifd0.includes(0x8825), 'no GPS');
    assert.ok(!left?.ifd0.includes(0x010f), 'no camera');
    assert.ok(!(await fs.readFile(output)).includes('Phone Maker'));
    // Upright as it looked, with its colour profile.
    assert.deepEqual(
      [made.width, made.height, made.orientation ?? 1],
      [300, 400, 1],
    );
    assert.ok(red(await colourAt(output, 150, 5)));
    assert.ok(made.icc);
  });

  test('Remove Metadata: only the location, keeping the rest', async () => {
    const source = await phonePhoto('somewhere.jpg');
    const { ended, outputs } = await runTool('remove-metadata', [source], {
      location: true,
      cameraDetails: false,
      dateTime: false,
    });
    assert.equal(ended[0].status, 'done', String(ended[0].error));
    const made = await meta(outputs(ended[0].id)[0]);
    assert.ok(made.exif);
    const left = images.exif.listExif(made.exif);
    assert.ok(left);
    assert.deepEqual(left.gps, []);
    assert.ok(!left.ifd0.includes(0x8825));
    assert.ok(left.ifd0.includes(0x010f), 'the camera stays');
    assert.ok(left.exif.includes(0x9003), 'the date stays');
    assert.equal(made.orientation ?? 1, 1);
    assert.ok(made.icc);
    // Nothing chosen: nothing to do, said plainly.
    const none = await runTool('remove-metadata', [source], {
      location: false,
      cameraDetails: false,
      dateTime: false,
    });
    assert.equal(
      none.ended[0].error,
      'Nothing to remove: turn on Location, Camera Details or Date & Time.',
    );
  });

  test(
    'HEIC in and out, through macOS',
    { skip: !existsSync('/usr/bin/sips') && 'needs macOS’s sips' },
    async () => {
      const source = await picture('to-heic.png', (sharp) =>
        solid(sharp, 120, 80, '#c80').png().toBuffer(),
      );
      const heic = await runTool('convert-images', [source], {
        format: 'HEIC',
      });
      assert.equal(heic.ended[0].status, 'done', String(heic.ended[0].error));
      const [made] = heic.outputs(heic.ended[0].id);
      assert.match(made, /\.heic$/);
      const back = await runTool('convert-images', [made], { format: 'JPEG' });
      assert.equal(back.ended[0].status, 'done', String(back.ended[0].error));
      const jpeg = await meta(back.outputs(back.ended[0].id)[0]);
      assert.deepEqual(
        [jpeg.format, jpeg.width, jpeg.height],
        ['jpeg', 120, 80],
      );
    },
  );
});

// Convert Video and Merge Videos, with vendor/'s FFmpeg, on clips made by
// it with its own encoders.
describe(
  'video containers',
  { skip: !existsSync(vendorFfmpeg) && 'no vendor ffmpeg' },
  () => {
    const handlers = new Map<string, ToolHandler>();
    const outDir = () => path.join(tmp, 'containers-out');
    const inDir = () => path.join(tmp, 'containers-in');
    let encoders = '';
    /** Whether vendor/'s FFmpeg has every one of these encoders. */
    const hasEncoders = (...names: string[]) =>
      names.every((name) => new RegExp(`\\s${name}\\s`).test(encoders));
    const h264 = () =>
      ['libx264', 'h264_videotoolbox'].find((name) => hasEncoders(name))!;

    before(async () => {
      for (const id of ['convert-video', 'merge-videos']) {
        const handler = await import(`../tools/video/${id}/handler.ts`).catch(
          () => null,
        );
        if (handler?.default) handlers.set(id, handler.default);
      }
      await fs.mkdir(outDir(), { recursive: true });
      await fs.mkdir(inDir(), { recursive: true });
      encoders = ffmpegOk(['-encoders']).toString();
    });

    /** A clip made by vendor/'s FFmpeg from a test picture and tone. */
    function clip(
      name: string,
      {
        seconds = 2,
        size = '320x240',
        rate = 25,
        video = ['-c:v', h264(), '-b:v', '500k', '-pix_fmt', 'yuv420p'],
        sound = true,
        extra = [] as string[],
        before = [] as string[],
      } = {},
    ) {
      const file = path.join(inDir(), name);
      ffmpegOk([
        ...before,
        '-f',
        'lavfi',
        '-i',
        `testsrc=duration=${seconds}:size=${size}:rate=${rate}`,
        ...(sound
          ? ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`]
          : []),
        ...extra,
        ...video,
        ...(sound ? ['-c:a', 'aac', '-b:a', '128k'] : []),
        '-shortest',
        file,
      ]);
      return file;
    }

    /** Every stream of a file, as ffprobe sees it. */
    const streamsOf = (file: string) => {
      const probe = spawnSync(vendorFfprobe, [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_type,codec_name,width,height,sample_rate:stream_side_data=rotation:format=duration',
        '-of',
        'json',
        file,
      ]);
      const json = JSON.parse(probe.stdout.toString()) as {
        streams: {
          codec_type: string;
          codec_name: string;
          width?: number;
          height?: number;
          sample_rate?: string;
          side_data_list?: { rotation?: number }[];
        }[];
        format: { duration?: string };
      };
      return { ...json, duration: Number(json.format.duration) };
    };
    /** Decodes a whole file, as a player would. */
    const plays = (file: string) =>
      ffmpegOk(['-v', 'error', '-i', file, '-f', 'null', '-']);

    async function runTool(
      toolId: string,
      files: string[],
      values: Record<string, unknown> = {},
    ) {
      const queue = new ToolQueue({
        handlers,
        getFfmpeg: () => resolveFfmpeg(vendorStore(path.join(tmp, 'toolkits'))),
        getOutputDir: outDir,
      });
      const jobs = queue.run(toolId, { files, links: [], values });
      const ended = await Promise.all(
        jobs.map(
          (job) =>
            new Promise<ReturnType<ToolQueue['list']>[number]>((resolve) => {
              const check = () => {
                const now = queue.list().find((one) => one.id === job.id)!;
                if (!['queued', 'running'].includes(now.status)) {
                  queue.off('job-updated', check);
                  resolve(now);
                }
              };
              queue.on('job-updated', check);
              check();
            }),
        ),
      );
      return { ended, outputs: (id: string) => queue.outputsOf(id), queue };
    }
    const noLeftovers = async () =>
      assert.deepEqual(
        (await fs.readdir(outDir())).filter((name) =>
          name.startsWith('.offlane-work-'),
        ),
        [],
      );

    /** A phone-like clip: H.264 and AAC, a second sound track, English
     *  subtitles, and a tag saying to turn it a quarter. */
    let phone = '';
    before(async () => {
      const subtitles = path.join(inDir(), 'words.srt');
      await fs.writeFile(
        subtitles,
        '1\n00:00:00,000 --> 00:00:01,000\nHello\n\n2\n00:00:01,000 --> 00:00:02,000\nAgain\n',
      );
      const made = clip('phone-untagged.mp4', {
        extra: [
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=880:duration=2',
          '-i',
          subtitles,
          '-map',
          '0:v',
          '-map',
          '1:a',
          '-map',
          '2:a',
          '-map',
          '3:s',
          '-c:s',
          'mov_text',
        ],
      });
      // Tagged as a phone does, on a copy: FFmpeg would turn the picture
      // itself while encoding.
      phone = path.join(inDir(), 'phone.mp4');
      ffmpegOk([
        '-display_rotation',
        '90',
        '-i',
        made,
        '-map',
        '0',
        '-c',
        'copy',
        phone,
      ]);
    });

    test('Convert Video: into MOV and MKV by copying, every track kept', async () => {
      for (const [format, subtitle] of [
        ['MOV', 'mov_text'],
        ['MKV', 'subrip'],
      ]) {
        const { ended, outputs } = await runTool('convert-video', [phone], {
          format,
        });
        const [job] = ended;
        assert.equal(job.status, 'done', String(job.error));
        assert.equal(job.note, 'Nothing was re-encoded, so nothing was lost.');
        const [output] = outputs(job.id);
        assert.equal(path.extname(output), `.${format.toLowerCase()}`);
        const { streams, duration } = streamsOf(output);
        assert.deepEqual(
          streams.map((one) => `${one.codec_type}:${one.codec_name}`),
          ['video:h264', 'audio:aac', 'audio:aac', `subtitle:${subtitle}`],
          format,
        );
        assert.ok(Math.abs(duration - 2) < 0.3, String(duration));
        plays(output);
      }
      // The turn tag survives a copy into MOV.
      const { ended, outputs } = await runTool('convert-video', [phone], {
        format: 'MOV',
      });
      const [video] = streamsOf(outputs(ended[0].id)[0]).streams;
      assert.equal(Math.abs(video.side_data_list?.[0]?.rotation ?? 0), 90);
      await noLeftovers();
    });

    test('Convert Video: into WebM and AVI by re-encoding, upright', async () => {
      const formats = [
        ['WebM', ['libvpx-vp9', 'libopus'], 'vp9', 'opus'],
        ['AVI', ['mpeg4', 'libmp3lame'], 'mpeg4', 'mp3'],
      ] as const;
      for (const [format, needs, video, audio] of formats) {
        if (!hasEncoders(...needs)) continue;
        const { ended, outputs } = await runTool('convert-video', [phone], {
          format,
        });
        const [job] = ended;
        assert.equal(job.status, 'done', String(job.error));
        const [output] = outputs(job.id);
        const { streams } = streamsOf(output);
        const kinds = streams.map(
          (one) => `${one.codec_type}:${one.codec_name}`,
        );
        assert.deepEqual(kinds.slice(0, 3), [
          `video:${video}`,
          `audio:${audio}`,
          `audio:${audio}`,
        ]);
        // Turned upright as it was re-encoded: 240 wide, 320 high.
        assert.deepEqual([streams[0].width, streams[0].height], [240, 320]);
        assert.ok(!streams[0].side_data_list?.length);
        if (format === 'WebM') assert.equal(kinds[3], 'subtitle:webvtt');
        if (format === 'AVI') {
          assert.equal(kinds.length, 3);
          assert.equal(
            job.note,
            'AVI can’t hold subtitles, so 1 subtitle track was left out.',
          );
        }
        plays(output);
      }
    });

    test('Convert Video: a WebM back into MP4, the original untouched', async () => {
      if (!hasEncoders('libvpx-vp9', 'libopus')) return;
      const webm = clip('web.webm', {
        video: ['-c:v', 'libvpx-vp9', '-b:v', '300k', '-deadline', 'realtime'],
        sound: false,
      });
      const before = createHash('sha256')
        .update(await fs.readFile(webm))
        .digest('hex');
      const { ended, outputs } = await runTool('convert-video', [webm], {
        format: 'MP4',
      });
      assert.equal(ended[0].status, 'done', String(ended[0].error));
      const { streams } = streamsOf(outputs(ended[0].id)[0]);
      // MP4 holds VP9 as it is.
      assert.equal(streams[0].codec_name, 'vp9');
      assert.equal(
        createHash('sha256')
          .update(await fs.readFile(webm))
          .digest('hex'),
        before,
      );
    });

    test('Convert Video: cancelled, nothing is left behind', async () => {
      // H.264 into AVI is re-encoded, which takes a while at this size.
      const long = clip('long.mp4', { seconds: 30, size: '1280x720' });
      const queue = new ToolQueue({
        handlers,
        getFfmpeg: () => resolveFfmpeg(vendorStore(path.join(tmp, 'toolkits'))),
        getOutputDir: outDir,
      });
      const listed = await fs.readdir(outDir());
      const [job] = queue.run('convert-video', {
        files: [long],
        links: [],
        values: { format: 'AVI' },
      });
      const statusOf = () =>
        queue.list().find((one) => one.id === job.id)?.status;
      // Until it is writing: however fast the machine, not done yet.
      const writing = async () =>
        (await fs.readdir(outDir())).some((name) => !listed.includes(name));
      for (let waited = 0; !(await writing()) && waited < 300; waited++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.equal(statusOf(), 'running', 'still under way when cancelled');
      queue.cancel(job.id);
      for (let waited = 0; statusOf() === 'running' && waited < 100; waited++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.equal(statusOf(), 'cancelled');
      // The work folder goes as the handler unwinds.
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.deepEqual(await fs.readdir(outDir()), listed);
    });

    test('Merge Videos: alike clips joined as they are, whatever their names', async () => {
      const first = clip('-first.mp4', { seconds: 2 });
      const odd = clip("it's\nodd.mp4", { seconds: 3 });
      const { ended, outputs } = await runTool('merge-videos', [first, odd]);
      const [job] = ended;
      assert.equal(ended.length, 1, 'one job for them all');
      assert.equal(job.status, 'done', String(job.error));
      assert.equal(
        job.note,
        'Joined without re-encoding, so nothing was lost.',
      );
      const [output] = outputs(job.id);
      assert.equal(path.basename(output), '-first-merged.mp4');
      const { streams, duration } = streamsOf(output);
      assert.deepEqual(
        streams.map((one) => one.codec_type),
        ['video', 'audio'],
      );
      assert.ok(Math.abs(duration - 5) < 0.3, String(duration));
      plays(output);
      await noLeftovers();
    });

    test('Merge Videos: different sizes, a silent clip and a turned one', async () => {
      const wide = clip('wide.mp4', { seconds: 2, size: '320x240', rate: 25 });
      const silent = clip('silent.mp4', {
        seconds: 1,
        size: '160x120',
        rate: 30,
        sound: false,
      });
      // A phone's portrait clip: stored 320 × 240, tagged to turn.
      const stored = clip('stored.mp4', { seconds: 2, size: '320x240' });
      const turned = path.join(inDir(), 'turned.mp4');
      ffmpegOk(['-display_rotation', '90', '-i', stored, '-c', 'copy', turned]);
      const { ended, outputs } = await runTool('merge-videos', [
        wide,
        silent,
        turned,
      ]);
      const [job] = ended;
      assert.equal(job.status, 'done', String(job.error));
      assert.match(job.note ?? '', /fitted into 320 × 240, with black bars/);
      assert.match(job.note ?? '', /Clips with no sound are silent in it\./);
      const [output] = outputs(job.id);
      const { streams, duration } = streamsOf(output);
      const [video, audio] = streams;
      assert.deepEqual(
        [video.codec_type, video.width, video.height],
        ['video', 320, 240],
      );
      assert.equal(audio.codec_type, 'audio');
      assert.ok(Math.abs(duration - 5) < 0.4, String(duration));
      plays(output);
      // The turned clip stands upright in the middle, with bars each side:
      // a frame from it has black at its left edge.
      const frame = path.join(inDir(), 'frame.png');
      ffmpegOk(['-ss', '4', '-i', output, '-frames:v', '1', frame]);
      const pixels = ffmpegOk([
        '-i',
        frame,
        '-vf',
        'crop=4:4:2:118',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'gray',
        '-',
      ]);
      assert.ok(
        [...pixels].every((value) => value < 30),
        'black bar',
      );
      await noLeftovers();
    });

    test('Merge Videos: one clip alone is refused', async () => {
      const { ended } = await runTool('merge-videos', [phone]);
      assert.equal(ended[0].error, 'Choose two or more videos to merge.');
    });

    test(
      'Convert Video: HEVC is copied into MP4, and refused for WebM',
      {
        skip:
          process.platform !== 'darwin' &&
          'needs macOS’s own HEVC encoder to make the clip',
      },
      async () => {
        const hevc = clip('hevc.mov', {
          video: ['-c:v', 'hevc_videotoolbox', '-tag:v', 'hvc1'],
        });
        const mp4 = await runTool('convert-video', [hevc], { format: 'MP4' });
        assert.equal(mp4.ended[0].status, 'done', String(mp4.ended[0].error));
        assert.equal(
          streamsOf(mp4.outputs(mp4.ended[0].id)[0]).streams[0].codec_name,
          'hevc',
        );
        const webm = await runTool('convert-video', [hevc], { format: 'WebM' });
        assert.equal(
          webm.ended[0].error,
          'This video is in HEVC (H.265), which Offlane can’t convert yet. It can still go into MP4, MOV or MKV, as it is.',
        );
      },
    );
  },
);

/** An FFmpeg to run the launcher's rows with: vendor/'s, else one on the
 *  PATH (a system's own build), else none. */
function anyFfmpeg(): { ffmpeg: string; ffprobe: string } | null {
  const vendor = resolveFfmpeg(vendorStore(path.join(os.tmpdir(), 'none')));
  if (vendor) return { ffmpeg: vendor.ffmpeg, ffprobe: vendor.ffprobe };
  const found = (name: string) =>
    spawnSync('/usr/bin/which', [name], { encoding: 'utf8' }).stdout.trim();
  const ffmpeg = found('ffmpeg');
  const ffprobe = found('ffprobe');
  return ffmpeg && ffprobe ? { ffmpeg, ffprobe } : null;
}

describe('launcher runs', { skip: !anyFfmpeg() && 'no FFmpeg here' }, () => {
  const tools = loadToolFiles();
  const sha = (file: string) =>
    createHash('sha256').update(readFileSync(file)).digest('hex');
  let dir = '';
  let video = '';
  let sound = '';

  before(async () => {
    const ffmpeg = anyFfmpeg();
    assert.ok(ffmpeg);
    dir = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'launcher-runs-')),
    );
    video = path.join(dir, 'clip.mov');
    sound = path.join(dir, 'song.wav');
    // A second of picture and sound, and a second of sound.
    const clips: string[][] = [
      [
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=320x180:rate=15:duration=1',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-shortest',
        video,
      ],
      ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', sound],
    ];
    for (const args of clips) {
      const made: { status: number | null; stderr: string } = spawnSync(
        ffmpeg.ffmpeg,
        ['-v', 'error', '-y', ...args],
        { encoding: 'utf8' },
      );
      assert.equal(made.status, 0, made.stderr);
    }
  });

  after(() => rmSync(dir, { recursive: true, force: true }));

  test('every video and audio row runs, and leaves its file as it was', async () => {
    const ffmpeg = anyFfmpeg();
    assert.ok(ffmpeg);
    console.log(
      `[launcher runs] ${spawnSync(ffmpeg.ffmpeg, ['-version'], { encoding: 'utf8' }).stdout.split('\n')[0]}`,
    );
    const handlers = new Map(
      tools
        // Image and PDF tools run only in the app, in workers of their own,
        // and those that need macOS's own engines only through its helper.
        .filter(
          ({ id, hasHandler, group }) =>
            hasHandler &&
            group !== 'images' &&
            group !== 'pdf' &&
            !catalog.find(({ manifest }) => manifest.id === id)?.manifest.needs
              ?.length,
        )
        .map(({ id, dir: folder }) => [
          id,
          (require(path.join(folder, 'handler.ts')) as { default: ToolHandler })
            .default,
        ]),
    );
    const queue = new ToolQueue({
      handlers,
      getFfmpeg: () => ({
        dir: path.dirname(ffmpeg.ffmpeg),
        ffmpeg: ffmpeg.ffmpeg,
        ffprobe: ffmpeg.ffprobe,
        variant: 'gpl',
        version: null,
      }),
      getOutputDir: () => path.join(dir, 'out'),
      engineOffers: ffmpegEngines,
    });
    await fs.mkdir(path.join(dir, 'out'));
    const runs = new QuickRuns({
      queue,
      ready: (id) => handlers.has(id),
      launchOf: (id) => tools.find((tool) => tool.id === id)?.launch,
      visible: () => true,
      changed: () => {},
      notify: () => {},
    });
    const before = { video: sha(video), sound: sha(sound) };
    const ended = (id: string) =>
      new Promise<void>((resolve) => {
        const check = () => {
          const shown = runs.list().find((one) => one.id === id);
          if (!shown || shown.state !== 'running') {
            queue.off('job-updated', check);
            resolve();
          }
        };
        queue.on('job-updated', check);
        check();
      });
    const facts = {
      name: 'clip.mov',
      ext: 'mov',
      kind: 'video' as const,
      count: 1,
      audioTracks: 1,
    };
    let count = 0;
    for (const tool of tools) {
      const { launch } = tool;
      if (!handlers.has(tool.id) || !launch) continue;
      if (launch.kind !== 'instant' && launch.kind !== 'choice') continue;
      const file = tool.accepts.includes('video') ? video : sound;
      for (const choice of launch.choices?.map(({ id }) => id) ?? [undefined]) {
        const id = runs.start({
          toolId: tool.id,
          choice,
          paths: [file],
          facts,
        });
        await ended(id);
        const shown = runs.list().find((one) => one.id === id);
        assert.equal(
          shown?.state,
          'done',
          `${tool.id} ${choice}: ${shown?.detail}`,
        );
        count += 1;
      }
    }
    assert.ok(count > 40, String(count));
    // Mute's output has no sound left.
    const id = runs.start({ toolId: 'mute-video', paths: [video] });
    await ended(id);
    const { files } = runs.act(id, 'reveal');
    const probed = JSON.parse(
      spawnSync(
        ffmpeg.ffprobe,
        ['-v', 'error', '-show_streams', '-of', 'json', files[0]],
        { encoding: 'utf8' },
      ).stdout,
    ) as { streams: { codec_type: string }[] };
    assert.ok(!probed.streams.some(({ codec_type }) => codec_type === 'audio'));
    // Nothing it ran on was changed.
    assert.deepEqual({ video: sha(video), sound: sha(sound) }, before);
  });
});

describe('Replace Audio', { skip: noFfmpeg ?? false }, () => {
  /** A folder of its own for each run's output, so names never clash. */
  const outDir = () =>
    mkdtempSync(path.join(tmp, 'replace-audio-out-'), { encoding: 'utf8' });
  /** Only what is near 440 Hz, or 1000 Hz: each tone heard on its own. */
  const near = (hz: number) =>
    Array(2).fill(`bandpass=f=${hz}:width_type=h:w=60`).join(',');
  const at440 = near(440);
  const at1000 = near(1000);

  before(() => {
    console.log(
      `[replace audio] ${spawnSync(fixtureFfmpeg!, ['-version'], { encoding: 'utf8' }).stdout.split('\n')[0]}`,
    );
  });

  /** A queue that runs Replace Audio with the fixtures' FFmpeg. */
  const tools = (dir = outDir()) =>
    new ToolQueue({
      handlers: new Map([['replace-audio', replaceAudio]]),
      getFfmpeg: () => ({
        dir: path.dirname(fixtureFfmpeg!),
        ffmpeg: fixtureFfmpeg!,
        ffprobe: fixtureFfprobe!,
        variant: 'gpl',
        version: null,
      }),
      getOutputDir: () => dir,
      engineOffers: ffmpegEngines,
    });

  /** Runs it on `video` with `audio` and waits for it to end. */
  async function replace(
    video: string,
    audio: string,
    values: Record<string, unknown> = {},
  ) {
    const queue = tools();
    const [job] = queue.run('replace-audio', {
      files: [video],
      links: [],
      values: { audio: path.basename(audio), ...values },
      attachments: { audio },
    });
    const ended = await new Promise<ReturnType<ToolQueue['list']>[number]>(
      (resolve) => {
        const check = () => {
          const now = queue.list().find((one) => one.id === job.id)!;
          if (!['queued', 'running'].includes(now.status)) {
            queue.off('job-updated', check);
            resolve(now);
          }
        };
        queue.on('job-updated', check);
        check();
      },
    );
    const [output] = queue.outputsOf(job.id);
    return { job: ended, output };
  }

  /** The loudest a file's sound gets from `start` for `seconds`, in dB,
   *  through `filter` first if given. */
  function peakOf(file: string, start: number, seconds: number, filter = '') {
    const result = spawnSync(
      fixtureFfmpeg!,
      [
        '-hide_banner',
        '-nostdin',
        '-ss',
        String(start),
        '-t',
        String(seconds),
        '-i',
        file,
        '-map',
        '0:a:0',
        '-af',
        `${filter ? `${filter},` : ''}volumedetect`,
        '-f',
        'null',
        '-',
      ],
      { encoding: 'utf8' },
    );
    const peak = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(result.stderr);
    assert.ok(peak, result.stderr);
    return peak[1] === '-inf' ? -Infinity : Number(peak[1]);
  }

  test('shorter audio: the video’s length is kept, with silence after', async () => {
    const video = clip({ seconds: 3 });
    const before = readFileSync(video);
    const { job, output } = await replace(video, tone(1, { frequency: 1000 }));
    assert.equal(job.status, 'done', job.error ?? '');
    assert.deepEqual(job.outputs, ['clip-new-audio.mp4']);
    const facts = fixtureProbe(output);
    assert.ok(Math.abs(facts.seconds - 3) < 0.2, String(facts.seconds));
    assert.equal(facts.audio?.codec, 'aac');
    assert.ok(peakOf(output, 0.1, 0.7) > -20);
    assert.ok(peakOf(output, 1.6, 1.2) < -80);
    // Its own 440 Hz tone is gone.
    assert.ok(peakOf(output, 0.1, 0.7, at440) < -30);
    // The picture is copied as it was, and the video left as it was.
    assert.equal(facts.video?.codec, fixtureProbe(video).video?.codec);
    assert.ok(before.equals(readFileSync(video)));
  });

  test('Loop to Fill: the audio repeats to the end', async () => {
    const { job, output } = await replace(clip({ seconds: 3 }), tone(1), {
      loopToFill: true,
    });
    assert.equal(job.status, 'done', job.error ?? '');
    assert.ok(Math.abs(fixtureProbe(output).seconds - 3) < 0.2);
    assert.ok(peakOf(output, 2.1, 0.7) > -20);
  });

  test('longer audio is cut at the video’s end', async () => {
    const { job, output } = await replace(clip({ seconds: 2 }), tone(5));
    assert.equal(job.status, 'done', job.error ?? '');
    const seconds = fixtureProbe(output).seconds;
    assert.ok(Math.abs(seconds - 2) < 0.2, String(seconds));
  });

  test('Keep Original Sound: both are heard', async () => {
    const { job, output } = await replace(
      clip({ seconds: 2 }),
      tone(2, { frequency: 1000 }),
      { keepOriginal: true },
    );
    assert.equal(job.status, 'done', job.error ?? '');
    const old = peakOf(output, 0.2, 1.5, at440);
    const added = peakOf(output, 0.2, 1.5, at1000);
    assert.ok(old > -20, `the video's own: ${old} dB`);
    assert.ok(added > -35, `the new audio: ${added} dB`);
    // The new audio sits under the video's own.
    assert.ok(added < old - 6, `${added} dB under ${old} dB`);
  });

  test('Louder and Quieter are 6 dB either side of Same', async () => {
    const video = clip({ seconds: 2 });
    // A quiet tone, so Louder has room before full scale.
    const audio = tone(2, { frequency: 1000 });
    const soft = path.join(path.dirname(audio), 'soft.m4a');
    const made = spawnSync(fixtureFfmpeg!, [
      '-v',
      'error',
      '-i',
      audio,
      '-af',
      'volume=-20dB',
      soft,
    ]);
    assert.equal(made.status, 0, String(made.stderr));
    const peaks: Record<string, number> = {};
    for (const volume of ['Same', 'Louder', 'Quieter']) {
      const { job, output } = await replace(video, soft, { volume });
      assert.equal(job.status, 'done', job.error ?? '');
      peaks[volume] = peakOf(output, 0.2, 1.5);
    }
    const up = peaks.Louder - peaks.Same;
    const down = peaks.Same - peaks.Quieter;
    assert.ok(Math.abs(up - 6) < 1.5, `Louder: ${up} dB`);
    assert.ok(Math.abs(down - 6) < 1.5, `Quieter: ${down} dB`);
  });

  test('a file whose sound outlasts its picture ends with the picture', async () => {
    // Two seconds of picture in a file five seconds long.
    const video = path.join(path.dirname(clip()), 'long-sound.mp4');
    const made = spawnSync(fixtureFfmpeg!, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=2:size=320x240:rate=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=5',
      '-c:v',
      'mpeg4',
      '-c:a',
      'aac',
      video,
    ]);
    assert.equal(made.status, 0, String(made.stderr));
    assert.ok(fixtureProbe(video).seconds > 4.5);
    const { job, output } = await replace(video, tone(1), { loopToFill: true });
    assert.equal(job.status, 'done', job.error ?? '');
    const seconds = fixtureProbe(output).seconds;
    assert.ok(seconds < 2.6, String(seconds));
  });

  test('a MOV stays a MOV; an MKV becomes MP4, saying so', async () => {
    const mov = await replace(clip({ format: 'mov' }), tone(2));
    assert.equal(mov.job.status, 'done', mov.job.error ?? '');
    assert.deepEqual(mov.job.outputs, ['clip-new-audio.mov']);
    assert.equal(mov.job.note, undefined);
    const mkv = await replace(clip({ format: 'mkv' }), tone(2));
    assert.equal(mkv.job.status, 'done', mkv.job.error ?? '');
    assert.deepEqual(mkv.job.outputs, ['clip-new-audio.mp4']);
    assert.equal(mkv.job.note, 'Saved as MP4 (the video was MKV).');
  });

  test('a video with no sound gets the audio; there was none to keep', async () => {
    const { job, output } = await replace(
      clip({ seconds: 2, audio: false }),
      tone(2),
      { keepOriginal: true },
    );
    assert.equal(job.status, 'done', job.error ?? '');
    assert.equal(fixtureProbe(output).audio?.codec, 'aac');
    assert.ok(peakOf(output, 0.2, 1.5) > -20);
    assert.equal(job.note, 'This video had no sound of its own to keep.');
  });

  test('audio with no sound is refused in words, and nothing is made', async () => {
    const silent = await replace(clip(), silence(2));
    assert.equal(silent.job.status, 'failed');
    assert.equal(
      silent.job.error,
      'silence.m4a is silent: there is no sound in it to use.',
    );
    const soundless = await replace(
      clip(),
      clip({ audio: false, name: 'picture' }),
    );
    assert.equal(soundless.job.status, 'failed');
    assert.equal(soundless.job.error, 'picture.mp4 has no sound in it.');
    assert.deepEqual(silent.job.outputs, []);
    assert.deepEqual(soundless.job.outputs, []);
    assert.equal(silent.output, undefined);
    assert.equal(soundless.output, undefined);
  });

  test('only as much audio as the video lasts is listened to', async () => {
    // Silent for the video's two seconds, then loud: what would be heard
    // is silent, and said so.
    const late = path.join(outDir(), 'late.m4a');
    const made = spawnSync(fixtureFfmpeg!, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=mono:d=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=4',
      '-filter_complex',
      '[0:a][1:a]concat=n=2:v=0:a=1',
      '-c:a',
      'aac',
      late,
    ]);
    assert.equal(made.status, 0, String(made.stderr));
    const quiet = await replace(clip({ seconds: 2 }), late);
    assert.equal(quiet.job.status, 'failed');
    assert.equal(
      quiet.job.error,
      'late.m4a is silent for as long as the video lasts: there is no sound in it to use.',
    );
    // A video long enough to reach the sound takes it.
    const heard = await replace(clip({ seconds: 6 }), late);
    assert.equal(heard.job.status, 'done', heard.job.error ?? '');
  });

  test('cancelled, it leaves no file', async () => {
    const dir = outDir();
    const queue = tools(dir);
    const audio = tone(60);
    const [job] = queue.run('replace-audio', {
      files: [clip({ seconds: 60 })],
      links: [],
      values: { audio: 'tone.m4a', loopToFill: true },
      attachments: { audio },
    });
    // Stopped once it has started its work.
    const status = await new Promise<string>((resolve) => {
      const check = () => {
        const now = queue.list().find((one) => one.id === job.id)!;
        if (now.status === 'running' && (now.progress ?? 0) > 0) {
          queue.cancel(job.id);
        }
        if (!['queued', 'running'].includes(now.status)) {
          queue.off('job-updated', check);
          resolve(now.status);
        }
      };
      queue.on('job-updated', check);
      check();
    });
    assert.equal(status, 'cancelled');
    assert.deepEqual(readdirSync(dir), []);
  });
});
describe(
  'Burn In Subtitles',
  { skip: !anyFfmpeg() && 'no FFmpeg here' },
  () => {
    let dir = '';
    let video = '';
    const subtitled = { start: 1, end: 2, text: 'Subtitles here, in white' };

    before(async () => {
      dir = await fs.realpath(
        await fs.mkdtemp(path.join(os.tmpdir(), 'burn-in-')),
      );
      await fs.mkdir(path.join(dir, 'out'));
      video = fixtureClip({ seconds: 4, size: [320, 240] });
      const ffmpeg = anyFfmpeg();
      console.log(
        `[burn in subtitles] ${spawnSync(ffmpeg!.ffmpeg, ['-version'], { encoding: 'utf8' }).stdout.split('\n')[0]}`,
      );
    });
    after(() => rmSync(dir, { recursive: true, force: true }));

    const tools = () => {
      const ffmpeg = anyFfmpeg()!;
      return new ToolQueue({
        handlers: new Map([['burn-in-subtitles', burnInSubtitles]]),
        getFfmpeg: () => ({
          dir: path.dirname(ffmpeg.ffmpeg),
          ffmpeg: ffmpeg.ffmpeg,
          ffprobe: ffmpeg.ffprobe,
          variant: 'gpl',
          version: null,
        }),
        getOutputDir: () => path.join(dir, 'out'),
        engineOffers: ffmpegEngines,
      });
    };
    /** Writes `text` as `name` in a folder of its own, called `folder`. */
    const subtitleFile = async (name: string, text: string, folder = 'in') => {
      const at = path.join(dir, folder);
      await fs.mkdir(at, { recursive: true });
      await fs.writeFile(path.join(at, name), text);
      return path.join(at, name);
    };
    /** Runs the tool on `input` with subtitle file `words`, to its end. */
    async function burn(
      words: string,
      values: Record<string, unknown> = {},
      input = video,
      stop?: (queue: ToolQueue, id: string) => void,
    ) {
      const queue = tools();
      const [job] = queue.run('burn-in-subtitles', {
        files: [input],
        links: [],
        values: { subtitles: 'From File', subtitleFile: 'x', ...values },
        attachments: { subtitleFile: words },
      });
      stop?.(queue, job.id);
      const ended = await new Promise<ReturnType<ToolQueue['list']>[number]>(
        (resolve) => {
          const check = () => {
            const now = queue.list().find((one) => one.id === job.id)!;
            if (!['queued', 'running'].includes(now.status)) {
              queue.off('job-updated', check);
              resolve(now);
            }
          };
          queue.on('job-updated', check);
          check();
        },
      );
      return { ended, outputs: queue.outputsOf(job.id) };
    }
    /** The bottom third of a frame at `seconds` (a picture's only one
     *  without), in grey, as bytes. */
    const footOf = (file: string, seconds?: number) => {
      const made = spawnSync(
        anyFfmpeg()!.ffmpeg,
        [
          '-v',
          'error',
          ...(seconds === undefined ? [] : ['-ss', String(seconds)]),
          '-i',
          file,
          '-vf',
          'scale=320:240,crop=iw:ih/3:0:ih*2/3,format=gray',
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-',
        ],
        { maxBuffer: 1 << 24 },
      );
      assert.equal(made.status, 0, String(made.stderr));
      return made.stdout;
    };
    /** The share of pixels in the foot that differ by more than a codec's
     *  noise between the original and the result. */
    const changed = (result: string, seconds: number) => {
      const before = footOf(video, seconds);
      const after = footOf(result, seconds);
      assert.equal(before.length, after.length);
      let count = 0;
      for (let i = 0; i < before.length; i++) {
        if (Math.abs(before[i] - after[i]) > 64) count += 1;
      }
      return count / before.length;
    };
    const leftovers = async () =>
      (await fs.readdir(os.tmpdir())).filter((name) =>
        name.startsWith('offlane-subtitles-'),
      );

    test('the foot changes while a line shows, and not outside it', async () => {
      const already = await leftovers();
      const words = await subtitleFile('one.srt', fixtureSrt([subtitled]));
      for (const style of ['Outline', 'Box']) {
        const { ended, outputs } = await burn(words, { style });
        assert.equal(ended.status, 'done', ended.error ?? '');
        assert.equal(ended.note, undefined);
        const [output] = outputs;
        assert.match(path.basename(output), /^clip-subtitled( \(\d\))?\.mp4$/);
        const facts = fixtureProbe(output);
        assert.equal(facts.video?.codec, 'h264');
        assert.equal(facts.audio?.codec, 'aac');
        assert.ok(Math.abs(facts.seconds - 4) < 0.2, String(facts.seconds));
        const during = changed(output, 1.5);
        // A short line on a small frame is about 1% of its foot.
        assert.ok(during > 0.005, `${style}: ${during} changed at 1.5 s`);
        for (const at of [0.5, 3]) {
          const outside = changed(output, at);
          assert.ok(outside < 0.001, `${style}: ${outside} changed at ${at} s`);
        }
      }
      // The box covers more of the foot than letters with an edge.
      const box = (await burn(words, { style: 'Box' })).outputs[0];
      const outline = (await burn(words, { style: 'Outline' })).outputs[0];
      assert.ok(changed(box, 1.5) > changed(outline, 1.5));
      // Larger letters cover more.
      const large = (await burn(words, { textSize: 'Large' })).outputs[0];
      const small = (await burn(words, { textSize: 'Small' })).outputs[0];
      assert.ok(changed(large, 1.5) > changed(small, 1.5));
      // Its work folder is gone.
      assert.deepEqual(await leftovers(), already);
    });

    test('accented, right-to-left and CJK lines, in SRT, VTT and ASS', async () => {
      for (const [name, text] of [
        ['all.srt', fixtureSrt()],
        ['all.vtt', fixtureVtt()],
        ['all.ass', fixtureAss()],
      ]) {
        const words = await subtitleFile(name, text);
        const { ended, outputs } = await burn(words);
        assert.equal(ended.status, 'done', `${name}: ${ended.error ?? ''}`);
        assert.ok(changed(outputs[0], 1) > 0.005, name);
        assert.equal(
          ended.note,
          name.endsWith('.ass') ? ASS_LOOK_KEPT : undefined,
          name,
        );
      }
    });

    test("a file whose name and folder hold : and ' is read as it is", async () => {
      const words = await subtitleFile(
        "it's: here, [1].srt",
        fixtureSrt([subtitled]),
        "a'b:c;d",
      );
      const { ended, outputs } = await burn(words);
      assert.equal(ended.status, 'done', ended.error ?? '');
      assert.ok(changed(outputs[0], 1.5) > 0.005);
    });

    test('a crafted file is drawn in good time, or refused before work', async () => {
      // Sizes tens of thousands of pixels tall kept libass on each frame
      // for seconds: made smaller, the run takes about as long as any.
      const huge = fixtureAss([subtitled]).replace(
        /,(Subtitles here)/,
        ',{\\fs20000\\fscx100000\\fscy100000\\bord5000}$1',
      );
      const started = Date.now();
      const tamed = await burn(await subtitleFile('huge.ass', huge));
      assert.equal(tamed.ended.status, 'done', tamed.ended.error ?? '');
      assert.equal(tamed.ended.note, `${ASS_LOOK_KEPT} ${ASS_TAMED}`);
      assert.ok(Date.now() - started < 60_000, `${Date.now() - started} ms`);
      // A font that isn't anywhere is drawn in another, not left out.
      const missing = fixtureAss([subtitled]).replace(
        /,(Subtitles here)/,
        ',{\\fnNo Such Font Anywhere}$1',
      );
      const stood = await burn(await subtitleFile('font.ass', missing));
      assert.equal(stood.ended.status, 'done', stood.ended.error ?? '');
      assert.ok(changed(stood.outputs[0], 1.5) > 0.005);
      // Control characters among the words are taken out; the words drawn.
      const odd = await burn(
        await subtitleFile(
          'odd.srt',
          fixtureSrt([{ ...subtitled, text: 'Sub\u001btitles\u0007 here' }]),
        ),
      );
      assert.equal(odd.ended.status, 'done', odd.ended.error ?? '');
      assert.ok(changed(odd.outputs[0], 1.5) > 0.005);
      // One line of a million characters, or thousands of lines at once,
      // is refused before anything is drawn.
      const before = await fs.readdir(path.join(dir, 'out'));
      for (const [name, text, words] of [
        [
          'long.srt',
          fixtureSrt([{ ...subtitled, text: 'word '.repeat(200_000) }]),
          /Subtitle 1 of this SRT file is [\d,]+ characters long/,
        ],
        [
          'crowd.srt',
          fixtureSrt(Array.from({ length: 5000 }, () => subtitled)),
          /shows 5,000 subtitles at once at 0:01/,
        ],
      ] as const) {
        const started = Date.now();
        const { ended } = await burn(await subtitleFile(name, text));
        assert.equal(ended.status, 'failed', name);
        assert.match(ended.error ?? '', words);
        assert.ok(
          Date.now() - started < 10_000,
          `${name}: ${Date.now() - started} ms`,
        );
      }
      assert.deepEqual(await fs.readdir(path.join(dir, 'out')), before);
    });

    test('an upright video keeps its shape', async () => {
      const upright = fixtureClip({ seconds: 2, size: [240, 320] });
      const words = await subtitleFile('up.srt', fixtureSrt([subtitled]));
      const { ended, outputs } = await burn(words, {}, upright);
      assert.equal(ended.status, 'done', ended.error ?? '');
      const facts = fixtureProbe(outputs[0]);
      assert.deepEqual([facts.video?.width, facts.video?.height], [240, 320]);
    });

    test('a damaged or wrong file is refused in words, and nothing is left', async () => {
      const before = await fs.readdir(path.join(dir, 'out'));
      const cases: [string, string, RegExp][] = [
        [
          'bad.srt',
          '1\n00:00:01,000 -> 00:00:02,000\nOne\n\n2\n00:00:0x,000 --> 00:00:04,000\nTwo\n',
          /Line 6 of this SRT file has a time Offlane can’t read/,
        ],
        ['late.srt', fixtureSrt([cueCases.pastEnd]), /None of these subtitles/],
        ['words.vtt', fixtureSrt([subtitled]), /WEBVTT/],
      ];
      for (const [name, text, words] of cases) {
        const { ended } = await burn(await subtitleFile(name, text));
        assert.equal(ended.status, 'failed', name);
        assert.match(ended.error ?? '', words);
      }
      const none = await burn('');
      assert.equal(none.ended.status, 'failed');
      assert.match(none.ended.error ?? '', /Choose a subtitle file first/);
      // Transcribe hears the video, never the file sent with it: with no
      // language to hear, it is refused in words.
      const unheard = await burn(
        await subtitleFile('ok.srt', fixtureSrt([subtitled])),
        { subtitles: 'Transcribe' },
      );
      assert.equal(unheard.ended.status, 'failed');
      assert.match(unheard.ended.error ?? '', /Choose a language/);
      assert.deepEqual(await fs.readdir(path.join(dir, 'out')), before);
    });

    test('cancelled, it leaves no file', async () => {
      const before = await fs.readdir(path.join(dir, 'out'));
      const words = await subtitleFile('stop.srt', fixtureSrt([subtitled]));
      const long = fixtureClip({ seconds: 30, size: [640, 480] });
      const { ended } = await burn(words, {}, long, (queue, id) => {
        const stopSoon = (job: { id: string; status: string }) => {
          if (job.id === id && job.status === 'running') {
            queue.off('job-updated', stopSoon);
            setTimeout(() => queue.cancel(id), 300);
          }
        };
        queue.on('job-updated', stopSoon);
      });
      assert.equal(ended.status, 'cancelled');
      assert.deepEqual(await fs.readdir(path.join(dir, 'out')), before);
    });

    test('the preview is one frame, drawn by the same filter', async () => {
      const words = await subtitleFile('preview.srt', fixtureSrt([subtitled]));
      const into = path.join(dir, 'previews');
      const before = await fs.readdir(path.join(dir, 'out'));
      const made = await tools().preview(
        'burn-in-subtitles',
        {
          file: video,
          values: { subtitles: 'From File', subtitleFile: 'x', style: 'Box' },
          attachments: { subtitleFile: words },
        },
        { dir: into, signal: new AbortController().signal },
      );
      assert.match(made.output, /clip-subtitled\.jpg$/);
      const bytes = readFileSync(made.output);
      assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff]);
      // The frame from a little into the line, with the line on it.
      const plain = footOf(video, 1.25);
      const drawn = footOf(made.output);
      let count = 0;
      for (let i = 0; i < plain.length; i++) {
        if (Math.abs(plain[i] - drawn[i]) > 64) count += 1;
      }
      assert.ok(count / plain.length > 0.005, String(count / plain.length));
      assert.deepEqual(await fs.readdir(path.join(dir, 'out')), before);
      rmSync(made.output);
      // Without a file chosen, it says so.
      await assert.rejects(
        tools().preview(
          'burn-in-subtitles',
          { file: video, values: {} },
          { dir: into, signal: new AbortController().signal },
        ),
        /Choose a subtitle file first/,
      );
      assert.deepEqual(await fs.readdir(into), []);
    });
  },
);
