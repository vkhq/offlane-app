// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  deepLinkArg,
  DeepLinks,
  FOLDER_TOOLS,
  isAddable,
  isLauncherLink,
  type KnownTools,
  linkTools,
  MAX_FILES,
  parseDeepLink,
} from '../../main/deepLink';
import { ANY_FILE_TOOLS } from '../../shared/acceptFiles';
import { catalog } from 'offlane-core/shared';
import { schemeLink } from 'offlane-core/shared/launcher/scheme';
import { BUILT_IN_SCHEMES } from 'offlane-core/shared/launcher/schemeBuiltIns';

const tools: KnownTools = {
  ids: new Set([
    'compress-video',
    'create-archive',
    'download-video',
    'extract-archive',
    'record-audio',
  ]),
  takeFiles: new Set(['compress-video', 'create-archive', 'extract-archive']),
  takeFolders: new Set(['create-archive']),
};
const parse = (raw: string) => parseDeepLink(raw, tools);
const code = 'c0de_C0DE-c0de_C0DE-c0de';
const state = 'St4te-st4te_St4te-st4te';

test('a link names Home, History or Settings', () => {
  for (const raw of ['offlane://', 'offlane://home', 'offlane:home']) {
    assert.deepEqual(parse(raw), { kind: 'page', path: '/' }, raw);
  }
  assert.deepEqual(parse('offlane://history'), {
    kind: 'page',
    path: '/history',
  });
  assert.deepEqual(parse('offlane://HISTORY/'), {
    kind: 'page',
    path: '/history',
  });
  assert.deepEqual(parse('offlane://settings'), {
    kind: 'page',
    path: '/settings',
  });
  assert.deepEqual(parse('offlane://settings/background'), {
    kind: 'page',
    path: '/settings/background',
  });
  assert.equal(parse('offlane://history/x'), null);
  assert.equal(parse('offlane://settings/a/b'), null);
  assert.equal(parse('offlane://settings/a.b'), null);
  assert.equal(parse('offlane://settings/%3Cb%3E'), null);
});

test('a link opens a tool there is a page for, and no other route', () => {
  assert.deepEqual(parse('offlane://compress-video'), {
    kind: 'page',
    path: '/compress-video',
  });
  assert.equal(parse('offlane://no-such-tool'), null);
  assert.equal(parse('offlane://compress-video/extra'), null);
  assert.equal(parse('offlane://%2e%2e'), null);
  assert.equal(parse('offlane://compress-video%2F..'), null);
});

test('a tool that takes files opens with them, never with a relative path', () => {
  const a = encodeURIComponent('/Users/me/Movies/a clip.mov');
  const b = encodeURIComponent('C:\\Videos\\b.mp4');
  assert.deepEqual(parse(`offlane://compress-video?file=${a}&file=${b}`), {
    kind: 'page',
    path: '/compress-video',
    files: ['/Users/me/Movies/a clip.mov', 'C:\\Videos\\b.mp4'],
  });
  // The same file twice is added once.
  assert.deepEqual(parse(`offlane://compress-video?file=${a}&file=${a}`), {
    kind: 'page',
    path: '/compress-video',
    files: ['/Users/me/Movies/a clip.mov'],
  });
  assert.equal(parse('offlane://compress-video?file=Movies/a.mov'), null);
  assert.equal(parse('offlane://compress-video?file='), null);
  assert.equal(parse('offlane://compress-video?file=%2Fa%00b'), null);
  // Not for a tool that takes none.
  assert.equal(parse(`offlane://record-audio?file=${a}`), null);
  assert.equal(parse(`offlane://download-video?file=${a}`), null);
  const many = Array.from(
    { length: MAX_FILES + 1 },
    (_, i) => `file=%2Fv${i}.mov`,
  ).join('&');
  assert.equal(parse(`offlane://compress-video?${many}`), null);
});

test('a path is named plainly, and is more than the top of the disk', () => {
  for (const file of ['/', '//', '/a/../b', '/a/./b', '/..', 'C:\\..\\x']) {
    assert.equal(
      parse(`offlane://compress-video?file=${encodeURIComponent(file)}`),
      null,
      file,
    );
  }
  assert.deepEqual(parse('offlane://compress-video?file=%2Fa..b%2F.c'), {
    kind: 'page',
    path: '/compress-video',
    files: ['/a..b/.c'],
  });
});

test('a link gives folders only to a tool whose page takes them', () => {
  const folder = encodeURIComponent('/Users/me/Photos');
  assert.deepEqual(parse(`offlane://create-archive?file=${folder}`), {
    kind: 'page',
    path: '/create-archive',
    files: ['/Users/me/Photos'],
    folders: true,
  });
  assert.deepEqual(parse(`offlane://extract-archive?file=${folder}`), {
    kind: 'page',
    path: '/extract-archive',
    files: ['/Users/me/Photos'],
  });
  const file = { isFile: () => true, isDirectory: () => false };
  const dir = { isFile: () => false, isDirectory: () => true };
  const other = { isFile: () => false, isDirectory: () => false };
  assert.equal(isAddable(file, {}), true);
  assert.equal(isAddable(file, { folders: true }), true);
  assert.equal(isAddable(dir, {}), false);
  assert.equal(isAddable(dir, { folders: true }), true);
  assert.equal(isAddable(other, { folders: true }), false);
});

// What the tools' pages take, read from their source as the tests of the
// catalogue read it.
const toolsDir = path.join(__dirname, '..', '..', 'tools');
const pages = readdirSync(toolsDir, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('/page.tsx'))
  .map((file) => ({
    id: file.split('/')[1],
    source: readFileSync(path.join(toolsDir, file), 'utf8'),
  }));
const pagesWith = (pattern: RegExp) =>
  pages
    .filter(({ source }) => pattern.test(source))
    .map(({ id }) => id)
    .sort();
const ANY_FILE = /\bdrop\(\s*'file',\s*'\*\/\*'/;
const FOLDERS = /\bwithFolders\(/;
const fromCatalog = linkTools(
  new Map(
    catalog.map(({ manifest }) => [
      manifest.id,
      { accepts: manifest.accepts ?? [] },
    ]),
  ),
);

test('a link may give files to every tool whose page takes any file', () => {
  const anyFile = pagesWith(ANY_FILE);
  assert.ok(anyFile.includes('create-archive'));
  assert.ok(anyFile.includes('extract-archive'));
  for (const id of anyFile) {
    assert.ok(fromCatalog.takeFiles.has(id), id);
    const raw = `offlane://${id}?file=%2Fa%2Fb`;
    assert.deepEqual(parseDeepLink(raw, fromCatalog)?.kind, 'page', id);
  }
  // The list names only such tools, and only those whose manifest names
  // no kind, which are the ones it is for.
  for (const id of ANY_FILE_TOOLS) {
    assert.ok(anyFile.includes(id), id);
    const entry = catalog.find(({ manifest }) => manifest.id === id);
    assert.deepEqual(entry?.manifest.accepts ?? [], [], id);
  }
});

test('a link gives folders to exactly the tools whose page takes them', () => {
  const withFolders = pagesWith(FOLDERS);
  assert.ok(withFolders.includes('create-archive'));
  assert.deepEqual([...FOLDER_TOOLS].sort(), withFolders);
  assert.deepEqual([...(fromCatalog.takeFolders ?? [])].sort(), withFolders);
});

test('a tool whose page takes no files, or a web link, is given none', () => {
  for (const id of ['record-audio', 'download-video']) {
    assert.ok(fromCatalog.ids.has(id), id);
    assert.equal(fromCatalog.takeFiles.has(id), false, id);
    assert.equal(parseDeepLink(`offlane://${id}?file=%2Fa`, fromCatalog), null);
  }
  // Every tool that takes none from a link names no kind of file, and
  // its page takes no file of any kind.
  const takesSome = /\bdrop\w*\(|DeskView|Desk\b/;
  for (const id of fromCatalog.ids) {
    if (fromCatalog.takeFiles.has(id)) continue;
    const page = pages.find((one) => one.id === id);
    assert.equal(takesSome.test(page?.source ?? ''), false, id);
  }
});

test('a tool that takes a web link opens with one, and only a web link', () => {
  const video = encodeURIComponent('https://example.com/watch?v=1&t=2');
  assert.deepEqual(parse(`offlane://download-video?link=${video}`), {
    kind: 'page',
    path: '/download-video',
    link: 'https://example.com/watch?v=1&t=2',
  });
  for (const link of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'offlane://history',
    'not a link',
  ]) {
    assert.equal(
      parse(`offlane://download-video?link=${encodeURIComponent(link)}`),
      null,
      link,
    );
  }
  assert.equal(parse(`offlane://compress-video?link=${video}`), null);
  assert.equal(
    parse(`offlane://download-video?link=${video}&link=${video}`),
    null,
  );
  assert.equal(
    parse(`offlane://download-video?link=${video}&file=%2Fa.mov`),
    null,
  );
});

test('a link opens the launcher, and nothing more', () => {
  for (const raw of [
    'offlane://launcher',
    'offlane://launcher/',
    'offlane://LAUNCHER',
    'offlane:launcher',
  ]) {
    assert.deepEqual(parse(raw), { kind: 'launcher' }, raw);
  }
  // More parts are no part of it.
  assert.equal(parse('offlane://launcher/folder'), null);
  assert.equal(parse('offlane://launchers'), null);
});

test('a link to the launcher types nothing in it, whatever it says', () => {
  for (const raw of [
    'offlane://launcher?q=',
    'offlane://launcher?q=folder',
    `offlane://launcher?q=${'a'.repeat(5000)}`,
    `offlane://launcher?q=${encodeURIComponent('a\nb')}`,
    'offlane://launcher?q=a&q=b',
    `offlane://launcher?q=${encodeURIComponent('offlane://run/x')}`,
  ]) {
    assert.deepEqual(parse(raw), { kind: 'launcher' }, raw.slice(0, 60));
  }
});

test('a link to the launcher is told apart from every other link', () => {
  for (const raw of [
    'offlane://launcher',
    'OFFLANE://Launcher/',
    'offlane://launcher?q=x',
  ]) {
    assert.equal(isLauncherLink(raw), true, raw);
  }
  for (const raw of [
    'offlane://',
    'offlane://history',
    'offlane://compress-video',
    'offlane://launcher/x',
    'offlane://run/command:launcher',
    'https://launcher',
    'not a link',
  ]) {
    assert.equal(isLauncherLink(raw), false, raw);
  }
});

test('links to the launcher can be left out of what waits', () => {
  const links = new DeepLinks();
  links.add('offlane://launcher');
  assert.equal(links.pending(), true);
  assert.equal(links.pending(isLauncherLink), false);
  links.add('offlane://history');
  assert.equal(links.pending(isLauncherLink), true);
});

test('a link to the launcher leaves alone what else it holds', () => {
  for (const raw of [
    'offlane://launcher?run=1',
    'offlane://launcher?file=%2Fetc%2Fhosts',
    'offlane://launcher?item=command:system-sleep&q=folder',
    'offlane://launcher#folder',
  ]) {
    assert.deepEqual(parse(raw), { kind: 'launcher' }, raw);
  }
});

test('a sign-in comes back with a code and its state, as made', () => {
  assert.deepEqual(parse(`offlane://auth?code=${code}&state=${state}`), {
    kind: 'sign-in',
    code,
    state,
  });
  assert.equal(parse(`offlane://auth?code=${code}`), null);
  assert.equal(parse(`offlane://auth?state=${state}`), null);
  assert.equal(parse(`offlane://auth?code=short&state=${state}`), null);
  assert.equal(parse(`offlane://auth?code=${code}!&state=${state}`), null);
  assert.equal(parse(`offlane://auth/x?code=${code}&state=${state}`), null);
});

test('a link that runs one of the launcher’s items is kept as it came', () => {
  for (const raw of [
    'offlane://run/command:system-sleep',
    'offlane://run/tool:compress-video',
    'OFFLANE://RUN/quicklink:a%20b',
  ]) {
    assert.deepEqual(parse(raw), { kind: 'run', url: raw }, raw);
  }
  // Not one the core reads: more parts, a question, nothing named.
  for (const raw of [
    'offlane://run',
    'offlane://run/',
    'offlane://run/command:system-sleep/x',
    'offlane://run/command:system-sleep?x=1',
    'offlane://run/a%2Fb',
  ]) {
    assert.equal(parse(raw), null, raw);
  }
});

test('anything else is no link of ours', () => {
  for (const raw of [
    'https://offlane.app/history',
    'offlanex://history',
    'not a url',
    '',
    `offlane://history?${'x'.repeat(17_000)}`,
  ]) {
    assert.equal(parse(raw), null, raw.slice(0, 40));
  }
});

test('the link is found among the arguments the app was started with', () => {
  assert.equal(
    deepLinkArg(['Offlane.exe', '--flag', 'offlane://history']),
    'offlane://history',
  );
  assert.equal(deepLinkArg(['Offlane.exe', 'OFFLANE://x']), 'OFFLANE://x');
  assert.equal(deepLinkArg(['Offlane.exe', '--show-job', 'x']), null);
});

test('links that came early wait until the app is ready, a few at most', () => {
  const links = new DeepLinks();
  assert.equal(links.pending(), false);
  for (let i = 0; i < 12; i++) links.add(`offlane://${i}`);
  assert.equal(links.pending(), true);
  const given: string[] = [];
  links.ready((raw) => given.push(raw));
  assert.equal(links.pending(), false);
  assert.equal(given.length, 8);
  assert.equal(given[0], 'offlane://0');
  links.add('offlane://later');
  assert.equal(given.at(-1), 'offlane://later');
});

test('a link that offers a colour scheme is kept as it came', () => {
  const raw = schemeLink(BUILT_IN_SCHEMES[1]);
  assert.deepEqual(parse(raw), { kind: 'scheme', url: raw });
  // What it packs keeps its capitals, which a page's route would lose.
  assert.notEqual(raw, raw.toLowerCase());
  // Not one: nothing packed, more parts, a question, or another word.
  for (const other of [
    'offlane://scheme',
    'offlane://scheme/',
    'offlane://scheme/abc/def',
    'offlane://scheme/abc?file=/x',
    'offlane://schemes/abc',
  ]) {
    assert.equal(parse(other), null, other);
  }
  // Too long to be a link of ours at all.
  assert.equal(parse(`offlane://scheme/${'a'.repeat(17 * 1024)}`), null);
});
