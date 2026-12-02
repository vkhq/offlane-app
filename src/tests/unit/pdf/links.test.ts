// The links on a PDF's pages: which addresses may ever be opened, links
// read with the real engine on plain, turned and cropped pages, links a
// hostile PDF might hold, and main's calls for them, opening one included.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';

import { PdfDocs } from '../../../main/pdf/docs';
import {
  NO_LINK,
  OPEN_EVERY,
  type PdfPage,
  registerPdfIpc,
} from '../../../main/pdf/ipc';
import { checkAnswer, checkAsk } from '../../../main/pdf/messages';
import type { WorkerHandle } from '../../../main/pdf/pool';
import { PdfReader } from '../../../main/pdf/reader';
import { PdfSecrets } from '../../../main/pdf/secrets';
import { loadEngine, openPdf } from '../../../main/pdf/worker/engine';
import { answerLinks, pageLinks } from '../../../main/pdf/worker/links';
import { answerOpen, forget } from '../../../main/pdf/worker/open';
import { serveReader } from '../../../main/pdf/worker/serve';
import { pageText } from '../../../main/pdf/worker/text';
import type { Box } from '../../../shared/pdf/jobs';
import {
  MAX_ADDRESS,
  MAX_LINKS,
  type PageLink,
  addressShown,
  checkLinks,
  linkBox,
  linkHeard,
  webAddress,
} from '../../../shared/pdf/links';
import { PDF_IPC, type PdfId, type PdfOpened } from '../../../shared/pdf/types';
import * as made from './documents';

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pdf-links-')));
after(() => rmSync(dir, { recursive: true, force: true }));

describe('addresses that may be opened', () => {
  test('web pages and email, as they would be opened', () => {
    assert.equal(webAddress('https://example.com'), 'https://example.com/');
    assert.equal(
      webAddress(' http://example.com/a?b=c#d '),
      'http://example.com/a?b=c#d',
    );
    assert.equal(
      webAddress('mailto:someone@example.com'),
      'mailto:someone@example.com',
    );
    assert.equal(webAddress('HTTPS://EXAMPLE.COM/X'), 'https://example.com/X');
  });

  test('a host in letters that only look like others shows as it is', () => {
    // A Cyrillic "а" in place of a Latin one.
    assert.equal(
      webAddress('https://exаmple.com/'),
      'https://xn--exmple-4nf.com/',
    );
  });

  test('anything else is never told', () => {
    for (const raw of [
      'javascript:void(0)',
      'JavaScript:alert(1)',
      'file:///etc/passwd',
      'data:text/html,hi',
      'ftp://example.com/',
      'smb://server/share',
      'x-apple.systempreferences:',
      'vbscript:x',
      '#page=3',
      'example.com',
      '',
      '   ',
      'mailto:',
      'https://',
      'https://user:secret@example.com/',
      'https://bank.example@evil.example/',
      'https://exa mple.com/',
      'https://example.com/‮gpj.exe',
      'https://example.com/\u0000',
      `https://example.com/${'a'.repeat(MAX_ADDRESS)}`,
      42,
      null,
      { href: 'https://example.com/' },
    ]) {
      assert.equal(webAddress(raw), null, String(raw));
    }
  });

  test('an email address is shown without its mailto', () => {
    assert.equal(addressShown('mailto:a@b.example'), 'a@b.example');
    assert.equal(addressShown('https://x.example/'), 'https://x.example/');
  });
});

describe('a link’s box and words', () => {
  test('kept within its page; too small to click is none', () => {
    assert.deepEqual(linkBox([10, 20, 30, 40], 100, 100), [10, 20, 30, 40]);
    assert.deepEqual(linkBox([-10, -20, 30, 40], 100, 100), [0, 0, 20, 20]);
    assert.deepEqual(linkBox([90, 90, 30, 40], 100, 100), [90, 90, 10, 10]);
    // A box given from its other corner.
    assert.deepEqual(linkBox([40, 60, -30, -40], 100, 100), [10, 20, 30, 40]);
    assert.equal(linkBox([200, 200, 30, 30], 100, 100), null);
    assert.equal(linkBox([10, 10, 0.5, 30], 100, 100), null);
    assert.equal(linkBox([NaN, 10, 10, 10], 100, 100), null);
    assert.equal(linkBox([0, 0, Infinity, 10], 100, 100), null);
  });

  test('what a screen reader hears', () => {
    const box: Box = [0, 0, 10, 10];
    assert.equal(
      linkHeard({ kind: 'page', box, page: 2, at: null }),
      'Go to Page 3',
    );
    assert.equal(
      linkHeard({ kind: 'page', box, page: 0, at: 10 }, 'iv'),
      'Go to Page iv',
    );
    assert.equal(
      linkHeard({ kind: 'web', box, address: 'https://example.com/' }),
      'Link to https://example.com/',
    );
    assert.equal(
      linkHeard({ kind: 'web', box, address: 'mailto:a@b.example' }),
      'Email a@b.example',
    );
  });
});

describe('main’s check of what the reader says', () => {
  const box = [1, 2, 3, 4];
  const good: PageLink[] = [
    { kind: 'page', box: [1, 2, 3, 4], page: 2, at: null },
    { kind: 'page', box: [1, 2, 3, 4], page: 0, at: 12.5 },
    { kind: 'web', box: [1, 2, 3, 4], address: 'https://example.com/' },
  ];

  test('links of the right shape are built afresh', () => {
    const raw = good.map((link) => ({ ...link, extra: 'x' }));
    assert.deepEqual(checkLinks(raw, 3), good);
    assert.deepEqual(checkLinks([], 3), []);
  });

  test('anything else is refused whole', () => {
    for (const raw of [
      null,
      {},
      [null],
      [{ kind: 'page', box, page: 3, at: null }],
      [{ kind: 'page', box, page: -1, at: null }],
      [{ kind: 'page', box, page: 0.5, at: null }],
      [{ kind: 'page', box, page: 0, at: -1 }],
      [{ kind: 'page', box, page: 0, at: NaN }],
      [{ kind: 'page', box, page: 0 }],
      [{ kind: 'page', box: [1, 2, -3, 4], page: 0, at: null }],
      [{ kind: 'page', box: [1, 2, 3], page: 0, at: null }],
      [{ kind: 'page', box: [1, 2, 3, Infinity], page: 0, at: null }],
      [{ kind: 'web', box, address: 'javascript:alert(1)' }],
      [{ kind: 'web', box, address: 'https://example.com' }],
      [{ kind: 'web', box, address: 'file:///etc/passwd' }],
      [{ kind: 'file', box, path: '/etc/passwd' }],
      Array.from({ length: MAX_LINKS + 1 }, () => good[0]),
    ]) {
      assert.equal(checkLinks(raw, 3), null, JSON.stringify(raw));
    }
  });

  test('the ask and its answer are checked as the others are', () => {
    const doc = 'doc_0000000000000000';
    assert.deepEqual(checkAsk({ do: 'links', doc, page: 2 }), {
      do: 'links',
      doc,
      page: 2,
    });
    assert.equal(checkAsk({ do: 'links', doc, page: -1 }), null);
    assert.equal(checkAsk({ do: 'links', doc: '../x', page: 0 }), null);
    const ask = { do: 'links', doc, page: 0 } as const;
    assert.deepEqual(checkAnswer(ask, good), good);
    assert.equal(
      checkAnswer(ask, [{ kind: 'web', box, address: 'x' }]),
      undefined,
    );
  });
});

// The worker's own code, with the real engine.

type Engine = Awaited<ReturnType<typeof loadEngine>>;
type PDFDocument = InstanceType<Engine['PDFDocument']>;

/** Adds a link annotation to page `index`, with its rectangle as the PDF
 *  writes it (from the bottom left, before any turn) and what it does. */
function addLink(
  pdf: PDFDocument,
  index: number,
  rect: number[],
  action: Record<string, unknown>,
) {
  const page = pdf.findPage(index);
  let annots = page.get('Annots');
  if (!annots.isArray()) annots = page.put('Annots', pdf.newArray());
  // Addresses, scripts and files are text in a PDF; other words are names.
  const written = Object.fromEntries(
    Object.entries(action).map(([key, value]) => [
      key,
      ['URI', 'JS', 'F'].includes(key) && typeof value === 'string'
        ? pdf.newString(value)
        : value,
    ]),
  );
  annots.push(
    pdf.addObject({ Type: 'Annot', Subtype: 'Link', Rect: rect, A: written }),
  );
}

/** `bytes` with links added by `add`. */
async function withAdded(
  bytes: Uint8Array,
  add: (pdf: PDFDocument) => void,
): Promise<Uint8Array> {
  const engine = await loadEngine();
  const document = engine.Document.openDocument(bytes, 'application/pdf');
  const pdf = document.asPDF()!;
  add(pdf);
  return pdf.saveToBuffer({}).asUint8Array().slice();
}

/** Whether `inner` lies within `outer`, give or take a point. */
const within = (inner: readonly number[], outer: readonly number[]) =>
  inner[0] >= outer[0] - 1 &&
  inner[1] >= outer[1] - 1 &&
  inner[0] + inner[2] <= outer[0] + outer[2] + 1 &&
  inner[1] + inner[3] <= outer[1] + outer[3] + 1;

describe('reading a page’s links', () => {
  test('to a page, to the web and to email; never a script', async () => {
    const document = await openPdf(await made.withLinks());
    const links = pageLinks(document, 0);
    assert.deepEqual(
      links.map(({ box: _box, ...rest }) => rest),
      [
        { kind: 'page', page: 2, at: null },
        { kind: 'web', address: made.links.web },
        { kind: 'web', address: made.links.mail },
      ],
    );
    // Where they were made, from the top left of the page as seen.
    assert.deepEqual(links[0].box, [72, 680, 228, 20]);
    assert.deepEqual(links[1].box, [72, 640, 228, 20]);
    assert.deepEqual(pageLinks(document, 1), []);
    assert.deepEqual(checkLinks(links, 3), links);
  });

  test('a link to a place on a page says how far down it goes', async () => {
    const bytes = await withAdded(await made.text(3), (pdf) => {
      const target = pdf.findPage(2);
      addLink(pdf, 0, [72, 72, 200, 100], {
        S: 'GoTo',
        D: [target, 'XYZ', 0, 642, 0],
      });
      // One that names only the page goes to the page.
      addLink(pdf, 0, [72, 172, 200, 200], { S: 'GoTo', D: [target, 'Fit'] });
    });
    const links = pageLinks(await openPdf(bytes), 0);
    assert.equal(links.length, 2);
    assert.deepEqual(
      links[0].kind === 'page' && [links[0].page, links[0].at],
      [2, 200],
    );
    assert.deepEqual(links[1].kind === 'page' && links[1].at, null);
  });

  test('on turned and cropped pages, boxes are where links are seen', async () => {
    for (const make of [made.turned, made.cropped]) {
      const bytes = await withAdded(await make(), (pdf) => {
        for (let i = 0; i < pdf.countPages(); i++) {
          // Round the line each page's words are on, as the file has it.
          addLink(pdf, i, [60, 730, 320, 790], {
            S: 'URI',
            URI: 'https://example.com/',
          });
        }
      });
      const document = await openPdf(bytes);
      for (let i = 0; i < document.countPages(); i++) {
        const [link] = pageLinks(document, i);
        const page = document.loadPage(i);
        const [x0, y0, x1, y1] = page.getBounds();
        page.destroy();
        const { words } = await pageText(document, i);
        if (words.length === 0) {
          // Cropped away with its words: kept within the page, or none.
          if (link) assert.ok(within(link.box, [0, 0, x1 - x0, y1 - y0]));
          continue;
        }
        assert.ok(link, `page ${i} of ${make.name}`);
        for (const word of words)
          assert.ok(
            within(word.box, link.box),
            `${make.name} ${i}: ${word.box} in ${link.box}`,
          );
        assert.ok(within(link.box, [0, 0, x1 - x0, y1 - y0]));
      }
    }
  });

  test('a hostile page: odd actions left out, many links cut short', async () => {
    const bytes = await withAdded(await made.text(2), (pdf) => {
      const odd: Record<string, unknown>[] = [
        { S: 'JavaScript', JS: 'app.alert(1)' },
        { S: 'Launch', F: '/Applications/Calculator.app' },
        { S: 'URI', URI: 'file:///etc/passwd' },
        { S: 'URI', URI: 'https://user:pw@example.com/' },
        { S: 'GoToR', F: 'other.pdf', D: [0, 'Fit'] },
        { S: 'GoTo', D: [99, 'Fit'] },
        { S: 'Named', N: 'Print' },
      ];
      for (const action of odd) addLink(pdf, 0, [10, 10, 100, 100], action);
      // Off the page, and too thin to click.
      addLink(pdf, 0, [5000, 5000, 5100, 5100], {
        S: 'URI',
        URI: 'https://a.example/',
      });
      addLink(pdf, 0, [10, 10, 10.2, 100], {
        S: 'URI',
        URI: 'https://b.example/',
      });
      for (let i = 0; i < MAX_LINKS + 50; i++)
        addLink(pdf, 1, [10, 10, 100, 100], {
          S: 'URI',
          URI: `https://example.com/${i}`,
        });
    });
    const document = await openPdf(bytes);
    assert.deepEqual(pageLinks(document, 0), []);
    const many = pageLinks(document, 1);
    assert.equal(many.length, MAX_LINKS);
    assert.deepEqual(checkLinks(many, 2), many);
  });
});

// Main's calls, over the reader with the worker's own code in this
// process.

function inProcessWorker(): WorkerHandle {
  const events = new EventEmitter();
  const take = serveReader(
    (message) =>
      setImmediate(() => events.emit('message', structuredClone(message))),
    () => 1,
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

class FakePage extends EventEmitter implements PdfPage {
  constructor(readonly id: number) {
    super();
  }
}

let next = 0;

function registered() {
  const tokens = new Map<string, string>();
  const reader = new PdfReader({ fork: inProcessWorker });
  const docs = new PdfDocs({
    reader: () => reader,
    resolve: (token) => tokens.get(token) ?? null,
  });
  const handlers = new Map<
    string,
    (page: PdfPage, ...args: unknown[]) => unknown
  >();
  const opened: string[] = [];
  let time = 10_000;
  registerPdfIpc({
    handleFrom: (channel, fn) => {
      handlers.set(channel, fn as never);
    },
    docs,
    secrets: new PdfSecrets(),
    openAddress: async (address) => {
      opened.push(address);
    },
    now: () => time,
  });
  const call = (channel: string, page: PdfPage, ...args: unknown[]) =>
    Promise.resolve(handlers.get(channel)!(page, ...args));
  const give = (bytes: Uint8Array) => {
    const file = path.join(dir, `main-${next++}.pdf`);
    writeFileSync(file, bytes);
    const token = `token-${next}`;
    tokens.set(token, file);
    return token;
  };
  const later = (ms: number) => {
    time += ms;
  };
  return { call, give, opened, later };
}

describe('a page asking main for links', () => {
  test('links come checked; only a web link opens, as the PDF says', async () => {
    const { call, give, opened, later } = registered();
    const page = new FakePage(1);
    const told = (await call(
      PDF_IPC.open,
      page,
      give(await made.withLinks()),
    )) as PdfOpened;
    const id = told.state === 'ready' ? told.info.id : '';
    const links = (await call(PDF_IPC.links, page, id, 0)) as PageLink[];
    assert.deepEqual(
      links.map((link) => link.kind),
      ['page', 'web', 'web'],
    );
    assert.ok(!JSON.stringify(links).includes(dir));

    // A link to a page isn't opened; nor one that isn't there.
    await assert.rejects(
      call(PDF_IPC.openLink, page, id, 0, 0),
      /can’t be opened/,
    );
    await assert.rejects(
      call(PDF_IPC.openLink, page, id, 0, 3),
      /can’t be opened/,
    );
    await assert.rejects(
      call(PDF_IPC.openLink, page, id, 1, 0),
      /can’t be opened/,
    );
    assert.deepEqual(opened, []);

    assert.equal(await call(PDF_IPC.openLink, page, id, 0, 1), true);
    assert.deepEqual(opened, [made.links.web]);
    // Not again straight away, even another one.
    assert.equal(await call(PDF_IPC.openLink, page, id, 0, 2), false);
    later(OPEN_EVERY);
    assert.equal(await call(PDF_IPC.openLink, page, id, 0, 2), true);
    assert.deepEqual(opened, [made.links.web, made.links.mail]);
  });

  test('another window, odd values and a locked PDF are refused', async () => {
    const { call, give, opened } = registered();
    const page = new FakePage(1);
    const told = (await call(
      PDF_IPC.open,
      page,
      give(await made.withLinks()),
    )) as PdfOpened;
    const id = told.state === 'ready' ? told.info.id : '';
    await assert.rejects(
      call(PDF_IPC.links, new FakePage(2), id, 0),
      /isn’t open/,
    );
    await assert.rejects(
      call(PDF_IPC.openLink, new FakePage(2), id, 0, 1),
      /isn’t open/,
    );
    for (const args of [
      [id, -1],
      [id, 0.5],
      [id, '0'],
      ['../x', 0],
      [{ id }, 0],
    ]) {
      await assert.rejects(call(PDF_IPC.links, page, ...args), /can’t be read/);
    }
    for (const index of [-1, 1.5, '1', null, 1e9]) {
      await assert.rejects(
        call(PDF_IPC.openLink, page, id, 0, index),
        new RegExp(NO_LINK),
      );
    }
    await assert.rejects(call(PDF_IPC.links, page, id, 9), /doesn’t have/);
    const locked = (await call(
      PDF_IPC.open,
      page,
      give(await made.locked('Made Up')),
    )) as PdfOpened;
    const lockedId = locked.state === 'locked' ? locked.id : '';
    await assert.rejects(
      call(PDF_IPC.links, page, lockedId, 0),
      /needs its password/,
    );
    assert.deepEqual(opened, []);
  });
});

describe('the worker’s ask', () => {
  const used: PdfId[] = [];
  afterEach(() => {
    for (const doc of used.splice(0)) forget(doc);
  });

  test('answers for an open document, by its id', async () => {
    const doc = 'links_00000000000000';
    used.push(doc);
    const file = path.join(dir, 'ask.pdf');
    writeFileSync(file, await made.withLinks());
    const signal = new AbortController().signal;
    await answerOpen({ do: 'open', doc, path: file }, { signal });
    const links = await answerLinks({ do: 'links', doc, page: 0 }, { signal });
    assert.equal(links.length, 3);
  });
});
