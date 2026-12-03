// Looking at how a PDF would come out smaller, before it is made: the
// worker's comparison of one page and its estimate, run for real on the
// engine; main's service around them, over a stand-in runner and over the
// real worker in this process; and the handle between the two pictures.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import sharp from 'sharp';

import type { OpenDoc } from '../../../main/pdf/docs';
import { LOOK_NOT_OPEN, LOOK_REFUSED, PdfLooks } from '../../../main/pdf/looks';
import { CANCELLED, PdfError } from '../../../main/pdf/messages';
import {
  type JobOptions,
  PdfJobs,
  type WorkerHandle,
} from '../../../main/pdf/pool';
import { WorkFailure } from '../../../main/pdf/worker/context';
import {
  NO_SUCH_PAGE,
  comparePage,
} from '../../../main/pdf/worker/compressLook';
import { serveJob } from '../../../main/pdf/worker/serve';
import { LOCAL_CONNECTION, localOwner } from 'offlane-core/shared/core/owner';
import {
  BIG_STEP,
  HALF,
  STEP,
  handleAt,
  handleKey,
  handleWords,
} from '../../../shared/pdf/beforeAfter';
import { COMPRESS_PRESETS } from 'offlane-core/shared/pdf/compress';
import type { PdfJob } from 'offlane-core/shared/pdf/jobs';
import {
  appLookBase,
  lookUrl,
  plainLookBase,
  readLookUrl,
} from 'offlane-core/shared/pdf/looks';
import * as made from './documents';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'compress-look-')));
after(() => rmSync(root, { recursive: true, force: true }));

/** A picture's size, and how far apart two pictures of the same size are:
 *  the mean difference of their channels, from 0 to 255. */
async function pixelsOf(png: Uint8Array) {
  const { data, info } = await sharp(png)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
async function apart(a: Uint8Array, b: Uint8Array) {
  const [one, two] = await Promise.all([pixelsOf(a), pixelsOf(b)]);
  assert.deepEqual([one.width, one.height], [two.width, two.height]);
  let sum = 0;
  for (let i = 0; i < one.data.length; i++) {
    sum += Math.abs(one.data[i] - two.data[i]);
  }
  return sum / one.data.length;
}

describe('a page compared in the worker', () => {
  test('is drawn as it is and as the preset makes it, the same size', async () => {
    const scan = await made.scan(3);
    const { before, after: smaller } = await comparePage(
      scan,
      '',
      1,
      COMPRESS_PRESETS.smaller,
      640,
    );
    const shown = await pixelsOf(before);
    assert.equal(shown.width, 640);
    const difference = await apart(before, smaller);
    // Drawn again at fewer dots, so not the same; yet the same page.
    assert.ok(difference > 0, 'the picture changed');
    assert.ok(difference < 12, `mean difference ${difference}`);
  });

  test('a page of text looks the same both ways', async () => {
    const text = await made.text(3);
    const { before, after: smaller } = await comparePage(
      text,
      '',
      2,
      COMPRESS_PRESETS.smaller,
      320,
    );
    assert.ok((await apart(before, smaller)) < 0.5);
  });

  test('a locked PDF is compared with its password', async () => {
    const locked = await made.locked('Zoë, a comma');
    const both = await comparePage(
      locked,
      'Zoë, a comma',
      0,
      COMPRESS_PRESETS.balanced,
      160,
    );
    assert.ok(both.before.length > 0 && both.after.length > 0);
    await assert.rejects(
      comparePage(locked, 'wrong', 0, COMPRESS_PRESETS.balanced, 160),
      WorkFailure,
    );
  });

  test('a page past the end says the PDF changed', async () => {
    await assert.rejects(
      comparePage(await made.text(2), '', 2, COMPRESS_PRESETS.best, 160),
      (error: Error) => error.message === NO_SUCH_PAGE,
    );
  });
});

describe('picture URLs of a comparison', () => {
  const ticket = 'A'.repeat(24);

  test('read back exactly as they were made', () => {
    for (const side of ['before', 'after'] as const) {
      const url = lookUrl(appLookBase, ticket, side);
      assert.deepEqual(readLookUrl(url), { ticket, side });
      assert.deepEqual(
        readLookUrl(lookUrl(plainLookBase, ticket, side), plainLookBase),
        { ticket, side },
      );
    }
  });

  test('anything else is nothing', () => {
    for (const url of [
      `pdf://look/${ticket}/middle.png`,
      `pdf://look/${ticket}/before.png/x`,
      `pdf://look/short/before.png`,
      `pdf://look/${ticket}/../before.png`,
      `pdf://doc/${ticket}/before.png`,
      `pdf://look/${ticket}/before.png?x=1`,
      `${plainLookBase}${ticket}/before.png`,
    ]) {
      assert.equal(readLookUrl(url), null, url);
    }
  });
});

/** A runner that keeps each job, and answers when told. */
function standIn() {
  const asked: {
    job: PdfJob;
    options: JobOptions;
    answer: (look: unknown) => void;
    fail: (error: Error) => void;
  }[] = [];
  return {
    asked,
    run: (job: PdfJob, options: JobOptions) =>
      new Promise<never>((resolve, reject) => {
        options.signal.addEventListener('abort', () =>
          reject(new PdfError(CANCELLED)),
        );
        asked.push({
          job,
          options,
          answer: (look) => resolve({ files: [], look } as never),
          fail: reject,
        });
      }),
  };
}

const ID = 'doc-aaaaaaaaaaaaaaaa';
const OTHER = 'doc-bbbbbbbbbbbbbbbb';
const weight = { total: 1000, pictures: 800, fonts: 100, other: 100 };
const png = new Uint8Array([137, 80, 78, 71, 1]);

/** Main's looks over `doc`, opened by window 1 with `password`. */
function service(doc: Partial<OpenDoc> = {}, password: string | null = null) {
  const runner = standIn();
  const open: OpenDoc = {
    path: path.join(root, 'Lease.pdf'),
    token: 't',
    version: 1,
    locked: false,
    pages: 3,
    ...doc,
  };
  const looks = new PdfLooks({
    docs: () => ({
      find: (owner, id) => (owner === localOwner(1) && id === ID ? open : null),
    }),
    passwordOf: () => password,
    jobs: () => runner,
    tempDir: root,
  });
  return { looks, runner, open };
}

/** Waits until the jobs runner has been asked for `count` jobs: each look
 *  makes a folder on disk first, which takes longer on a busy machine. */
async function asked(runner: { asked: unknown[] }, count: number) {
  const until = Date.now() + 5000;
  while (runner.asked.length < count && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  // A moment more, so a job asked for after it is seen too.
  await new Promise((resolve) => setTimeout(resolve, 5));
}

describe('looks in main', () => {
  test('only for a PDF the window has open and unlocked', async () => {
    const { looks } = service();
    for (const [owner, id] of [
      [2, ID],
      [1, OTHER],
      [1, 7],
    ] as const) {
      assert.throws(() => looks.estimate(localOwner(owner), id), {
        message: LOOK_NOT_OPEN,
      });
      await assert.rejects(
        looks.compare(localOwner(owner), id, 0, 'smaller', 320),
        {
          message: LOOK_NOT_OPEN,
        },
      );
    }
    const locked = service({ locked: true }).looks;
    assert.throws(() => locked.estimate(localOwner(1), ID), {
      message: LOOK_NOT_OPEN,
    });
  });

  test('a page, preset or width that isn’t one is refused', async () => {
    const { looks, runner } = service();
    for (const [page, preset, width] of [
      [3, 'smaller', 320],
      [-1, 'smaller', 320],
      [0.5, 'smaller', 320],
      [0, 'toString', 320],
      [0, 'tiny', 320],
      [0, 'smaller', 300],
      [0, 'smaller', '320'],
    ]) {
      await assert.rejects(
        looks.compare(localOwner(1), ID, page, preset, width),
        {
          message: LOOK_REFUSED,
        },
      );
    }
    assert.equal(runner.asked.length, 0);
  });

  test('an estimate asks for every preset once, with the password beside it', async () => {
    const { looks, runner } = service({}, 'pw');
    const first = looks.estimate(localOwner(1), ID);
    const again = looks.estimate(localOwner(1), ID);
    await asked(runner, 1);
    assert.equal(runner.asked.length, 1);
    const [{ job, options }] = runner.asked;
    assert.equal(job.kind, 'compress-estimate');
    assert.ok(job.kind === 'compress-estimate');
    assert.deepEqual(job.presets, [
      COMPRESS_PRESETS.smaller,
      COMPRESS_PRESETS.balanced,
      COMPRESS_PRESETS.best,
    ]);
    assert.deepEqual(options.secrets, { open: ['pw'] });
    runner.asked[0].answer({
      kind: 'estimate',
      weight,
      sizes: [300, 600, 900],
    });
    const value = await first;
    assert.deepEqual(value, {
      bytes: 1000,
      weight,
      sizes: { smaller: 300, balanced: 600, best: 900 },
    });
    assert.equal(await again, value);
    // Kept for this version.
    assert.equal(await looks.estimate(localOwner(1), ID), value);
    assert.equal(runner.asked.length, 1);
  });

  test('a new version, or a failure, is asked again', async () => {
    const { looks, runner, open } = service();
    const failing = assert.rejects(looks.estimate(localOwner(1), ID), {
      message: 'This PDF is damaged.',
    });
    await asked(runner, 1);
    runner.asked[0].fail(new PdfError('This PDF is damaged.'));
    await failing;
    void looks.estimate(localOwner(1), ID).catch(() => {});
    await asked(runner, 2);
    assert.equal(runner.asked.length, 2);
    open.version = 2;
    void looks.estimate(localOwner(1), ID).catch(() => {});
    await asked(runner, 3);
    assert.equal(runner.asked.length, 3);
  });

  test('the next comparison stops the last, and only the latest is served', async () => {
    const { looks, runner } = service();
    // Each failure is listened for as it is asked, as the page does.
    const first = assert.rejects(
      looks.compare(localOwner(1), ID, 0, 'smaller', 320),
      {
        message: CANCELLED,
      },
    );
    await asked(runner, 1);
    const second = looks.compare(localOwner(1), ID, 2, 'best', 640);
    await asked(runner, 2);
    await first;
    assert.equal(runner.asked[0].options.signal.aborted, true);
    const job = runner.asked[1].job;
    assert.ok(job.kind === 'compress-compare');
    assert.equal(job.page, 2);
    assert.equal(job.width, 640);
    assert.deepEqual(job.preset, COMPRESS_PRESETS.best);
    runner.asked[1].answer({ kind: 'compare', before: png, after: png });
    const urls = await second;
    const served = await looks.serve({ url: urls.before }, localOwner(1));
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/png');
    assert.equal(served.headers.get('cache-control'), 'no-store');
    assert.deepEqual(new Uint8Array(await served.arrayBuffer()), png);
    // Another window, a made-up ticket, or after the PDF closed: nothing.
    assert.equal(looks.serve({ url: urls.after }, localOwner(2)).status, 404);
    assert.equal(looks.serve({ url: urls.after }, null).status, 404);
    assert.equal(
      looks.serve(
        { url: lookUrl(appLookBase, 'B'.repeat(24), 'after') },
        localOwner(1),
      ).status,
      404,
    );
    assert.equal(
      looks.serve({ url: urls.after, method: 'POST' }, localOwner(1)).status,
      405,
    );
    looks.forget(ID as never);
    assert.equal(looks.serve({ url: urls.after }, localOwner(1)).status, 404);
  });

  test('closing a PDF or its window stops and drops its looks', async () => {
    const { looks, runner } = service();
    const estimating = assert.rejects(looks.estimate(localOwner(1), ID), {
      message: CANCELLED,
    });
    const comparing = assert.rejects(
      looks.compare(localOwner(1), ID, 0, 'smaller', 320),
      {
        message: CANCELLED,
      },
    );
    await asked(runner, 2);
    looks.forget(ID as never);
    await estimating;
    await comparing;
    assert.ok(runner.asked.every(({ options }) => options.signal.aborted));
    assert.deepEqual(looks.counts, { estimates: 0, comparing: 0, shown: 0 });

    const again = assert.rejects(
      looks.compare(localOwner(1), ID, 0, 'smaller', 320),
      {
        message: CANCELLED,
      },
    );
    await asked(runner, 3);
    looks.dropOwner(localOwner(1));
    await again;
    assert.deepEqual(looks.counts, { estimates: 0, comparing: 0, shown: 0 });

    // A connection closing stops what its pages asked for, and only that.
    const estimate = assert.rejects(looks.estimate(localOwner(1), ID), {
      message: CANCELLED,
    });
    const compare = assert.rejects(
      looks.compare(localOwner(1), ID, 0, 'smaller', 320),
      { message: CANCELLED },
    );
    await asked(runner, 5);
    looks.forgetConnection('c7');
    looks.forgetConnection('loc');
    assert.deepEqual(looks.counts, { estimates: 1, comparing: 1, shown: 0 });
    looks.forgetConnection(LOCAL_CONNECTION);
    await estimate;
    await compare;
    assert.deepEqual(looks.counts, { estimates: 0, comparing: 0, shown: 0 });
  });

  test('a look that comes back with the wrong answer fails', async () => {
    const { looks, runner } = service();
    const comparing = assert.rejects(
      looks.compare(localOwner(1), ID, 0, 'smaller', 320),
      PdfError,
    );
    await asked(runner, 1);
    runner.asked[0].answer({ kind: 'estimate', weight, sizes: [1, 2, 3] });
    await comparing;
  });
});

/** A worker whose code runs in this process, with every message copied as
 *  it would be between processes. */
function inProcess(): WorkerHandle {
  const events = new EventEmitter();
  const take = serveJob((message) =>
    setImmediate(() => events.emit('message', structuredClone(message))),
  );
  return {
    postMessage: (message) => take(structuredClone(message)),
    kill: () => {
      setImmediate(() => events.emit('exit', 0));
      return true;
    },
    on: events.on.bind(events) as WorkerHandle['on'],
  };
}

describe('looks over the real worker', () => {
  test('estimate a scan, and draw one of its pages both ways', async () => {
    const file = path.join(root, 'Scan.pdf');
    const bytes = await made.scan(2);
    writeFileSync(file, bytes);
    const looks = new PdfLooks({
      docs: () => ({
        find: (owner, id) =>
          owner === localOwner(1) && id === ID
            ? { path: file, token: 't', version: 1, locked: false, pages: 2 }
            : null,
      }),
      passwordOf: () => null,
      jobs: () => new PdfJobs({ fork: inProcess }),
      tempDir: root,
    });
    const estimate = await looks.estimate(localOwner(1), ID);
    assert.equal(estimate.bytes, bytes.length);
    assert.ok(estimate.sizes.smaller < bytes.length);
    assert.ok(estimate.sizes.smaller <= estimate.sizes.balanced);
    assert.ok(estimate.weight.pictures > estimate.weight.other);

    const urls = await looks.compare(localOwner(1), ID, 1, 'smaller', 320);
    for (const url of [urls.before, urls.after]) {
      const served = await looks.serve({ url }, localOwner(1));
      const shown = await pixelsOf(new Uint8Array(await served.arrayBuffer()));
      assert.equal(shown.width, 320);
    }
  });
});

describe('the handle between the two', () => {
  test('moves by keys as a slider does, within the page', () => {
    assert.equal(handleKey('ArrowRight', HALF), HALF + STEP);
    assert.equal(handleKey('ArrowLeft', HALF), HALF - STEP);
    assert.equal(handleKey('ArrowUp', HALF, true), HALF + BIG_STEP);
    assert.equal(handleKey('PageDown', HALF), HALF - BIG_STEP);
    assert.equal(handleKey('Home', 70), 0);
    assert.equal(handleKey('End', 30), 100);
    assert.equal(handleKey('ArrowRight', 99), 100);
    assert.equal(handleKey('ArrowLeft', 1, true), 0);
    assert.equal(handleKey('a', 50), null);
    assert.equal(handleKey('Enter', 50), null);
  });

  test('follows the pointer, and stays on the page', () => {
    assert.equal(handleAt(150, 100, 200), 25);
    assert.equal(handleAt(0, 100, 200), 0);
    assert.equal(handleAt(900, 100, 200), 100);
    assert.equal(handleAt(150, 100, 0), HALF);
    assert.equal(handleAt(Number.NaN, 100, 200), HALF);
  });

  test('says how much of each is shown', () => {
    assert.equal(handleWords(30), '30% as it is, 70% smaller');
    assert.equal(handleWords(150), '100% as it is, 0% smaller');
  });
});
