// The PDF bench: real screens over the real engine, in a plain browser,
// with no app around them. A small server builds each story in stories/,
// answers window.pdf and serves pages' pictures from this process, using
// the PDF worker's own engine code over the test documents.
//
//   npm run pdf-bench                      serve, and say where
//   npm run pdf-bench -- --shots <story>   take its pictures and report
//   npm run pdf-bench -- --shots           take every story's
//   npm run pdf-bench -- --audit [story…]  check names, contrast, targets,
//                                          the keyboard, Reduce Motion and 200%
//
// Options: --port <n>, --out <folder> (pictures; a temporary folder if not
// given), --scale <1|2>, --production (stories built as the app ships,
// without React's checks, for measuring speed). Pictures need a Chromium:
// CHROME_PATH, Playwright's own, or one on the PATH. With none, it says so
// and exits with 2; with anything to report, 1.
//
// For development only: nothing in the app imports it, and it is never
// shipped. It listens on this machine only.

import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { contentSecurityPolicy } from '../../src/shared/csp';
import { auditStories } from './audit';
import { type Built, buildStory, storyNames } from './build';
import { createBench } from './service';
import { findBrowser, takeShots } from './shots';

/** The most a call's arguments may be, as JSON. */
const bodyLimit = 64 * 1024;

const bench = createBench();
const builds = new Map<string, Built>();
/** Stories are built as the app ships, for measuring speed. */
let production = false;

function send(
  res: ServerResponse,
  status: number,
  type: string,
  body: string | Uint8Array,
  headers: Record<string, string> = {},
) {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, head: string, body: string) {
  return `<!doctype html>
<html lang="en-GB">
  <head>
    <meta charset="UTF-8" />
    <title>${escape(title)}</title>
    ${head}
  </head>
  <body>${body}</body>
</html>`;
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  let size = 0;
  const parts: Buffer[] = [];
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > bodyLimit) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  // Only this machine, by name, so a web page elsewhere can't reach the
  // bench through a name that points here.
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (host !== '127.0.0.1' && host !== 'localhost')
    return send(res, 403, 'text/plain', 'Not here.');

  const url = new URL(req.url ?? '/', 'http://localhost');
  const where = url.pathname;

  if (req.method === 'POST' && where.startsWith('/pdf/call/')) {
    // JSON only, so another site's page can't send a call without asking
    // first, and the bench never says yes.
    if (req.headers['content-type'] !== 'application/json')
      return send(res, 415, 'text/plain', 'JSON only.');
    const text = await readBody(req);
    let args: unknown = null;
    try {
      args = text === null ? null : JSON.parse(text);
    } catch {
      args = null;
    }
    const answer = await bench.call(where.slice('/pdf/call/'.length), args);
    return send(res, 200, 'application/json', JSON.stringify(answer));
  }

  if (req.method !== 'GET') return send(res, 405, 'text/plain', 'No.');

  if (where.startsWith('/pdf/look/')) {
    const answer = bench.look(where);
    return send(res, answer.status, answer.type, answer.body);
  }

  if (where.startsWith('/pdf/doc/')) {
    const answer = await bench.picture(`${where}${url.search}`);
    return send(res, answer.status, answer.type, answer.body);
  }

  // A browser asks for one on its own; nothing is the answer.
  if (where === '/favicon.ico') return send(res, 204, 'text/plain', '');

  if (where === '/') {
    const stories = await storyNames();
    const list = stories
      .map((name) => `<li><a href="/story/${name}">${escape(name)}</a></li>`)
      .join('');
    return send(
      res,
      200,
      'text/html; charset=utf-8',
      page('PDF Bench', '', `<h1>Stories</h1><ul>${list}</ul>`),
    );
  }

  const story = /^\/story\/([a-z0-9-]+)$/.exec(where)?.[1];
  if (story) {
    if (!(await storyNames()).includes(story))
      return send(res, 404, 'text/plain', 'No such story.');
    try {
      builds.set(story, await buildStory(story, { production }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`The story “${story}” didn’t build:\n${message}`);
      return send(
        res,
        500,
        'text/html; charset=utf-8',
        page(story, '', `<pre>${escape(message)}</pre>`),
      );
    }
    const built = builds.get(story)!;
    const css = [...built.keys()]
      .filter((file) => file.endsWith('.css'))
      .map((file) => `<link rel="stylesheet" href="/build/${story}/${file}" />`)
      .join('\n    ');
    return send(
      res,
      200,
      'text/html; charset=utf-8',
      page(
        story,
        css,
        `<div id="root"></div><script type="module" src="/build/${story}/story.js"></script>`,
      ),
      // The app's own rules, so a screen that breaks them breaks here too.
      { 'content-security-policy': contentSecurityPolicy },
    );
  }

  const asset = /^\/build\/([a-z0-9-]+)\/(.+)$/.exec(where);
  const file = asset && builds.get(asset[1])?.get(asset[2]);
  if (file) return send(res, 200, file.type, file.body);

  return send(res, 404, 'text/plain', 'Not found.');
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      shots: { type: 'boolean', default: false },
      audit: { type: 'boolean', default: false },
      port: { type: 'string' },
      out: { type: 'string' },
      scale: { type: 'string', default: '1' },
      production: { type: 'boolean', default: false },
    },
  });
  production = values.production;

  const stories = await storyNames();
  const asked = positionals.length > 0 ? positionals : stories;
  const unknown = asked.filter((story) => !stories.includes(story));
  if (unknown.length > 0) {
    console.error(
      `No story called ${unknown.join(', ')}. There are: ${stories.join(', ')}.`,
    );
    process.exit(1);
  }

  // Looked for before anything starts, so a machine with no browser hears
  // so at once.
  const wanted = values.shots || values.audit;
  const browser = wanted ? await findBrowser() : null;
  if (wanted && !browser) {
    console.error(
      'No browser found, so no pictures were taken. Set CHROME_PATH to a Chromium, or run `npx playwright install chromium`.',
    );
    process.exit(2);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) send(res, 500, 'text/plain', 'Something broke.');
      else res.end();
    });
  });
  const port = wanted ? 0 : Number(values.port ?? 5180);
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  if (!browser) {
    console.log(`PDF bench at ${origin}/`);
    for (const story of stories) console.log(`  ${origin}/story/${story}`);
    return;
  }

  console.log(`Using ${browser.found}: ${browser.path}`);
  if (values.audit) {
    let found = 0;
    try {
      for (const audit of await auditStories(browser, origin, asked)) {
        console.log(audit.story);
        for (const problem of audit.problems) console.log(`  ✗ ${problem}`);
        if (audit.problems.length === 0) console.log('  ✓ Nothing to report.');
        found += audit.problems.length;
      }
    } finally {
      bench.closeAll();
      server.close();
    }
    process.exit(found > 0 ? 1 : 0);
  }
  const outDir = path.resolve(
    values.out ?? path.join(os.tmpdir(), 'offlane-pdf-bench'),
  );
  const scale = values.scale === '2' ? 2 : 1;
  let problems = 0;
  try {
    for (const story of asked) {
      for (const shot of await takeShots(
        browser,
        origin,
        story,
        outDir,
        scale,
      )) {
        console.log(`${story} at ${shot.size}: ${shot.file}`);
        for (const problem of shot.problems) console.log(`  ✗ ${problem}`);
        if (shot.problems.length === 0) console.log('  ✓ Nothing to report.');
        problems += shot.problems.length;
      }
    }
  } finally {
    bench.closeAll();
    server.close();
  }
  process.exit(problems > 0 ? 1 : 0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
