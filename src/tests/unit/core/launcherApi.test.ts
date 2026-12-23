import assert from 'node:assert/strict';
import { builtinModules } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  launcherMethodNames,
  launcherTopicNames,
} from 'offlane-core/shared/core/launcherApi';
import { type Principal, scopesFor } from 'offlane-core/shared/core/principal';
import {
  grantableScopes,
  type Scope,
  scopes,
} from 'offlane-core/shared/core/scopes';
import { isTopic, mayHear, topicScopes } from '../../../shared/core/topics';
import { LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';
import { FILE_ACCESS_IPC } from '../../../shared/launcher/filesView';
import { UNDO_NEXT_IPC } from '../../../shared/launcher/undoNext';

const shared = path.resolve(__dirname, '../../../shared');
/** The core's shared code, which most of the app's imports reach. */
const coreShared = path.resolve(
  __dirname,
  '../../../../node_modules/offlane-core/shared',
);
const fromCore = 'offlane-core/shared/';

/** What a file imports, by the specifier written, types included. */
function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const statement =
    /^\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/gm;
  return [
    ...[...text.matchAll(statement)].map((match) => match[1] ?? ''),
    ...[
      ...text.matchAll(/\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g),
    ].map((match) => match[1] ?? ''),
  ];
}

function resolve(from: string, spec: string): string | null {
  const base = path.resolve(path.dirname(from), spec);
  for (const candidate of [`${base}.ts`, path.join(base, 'index.ts'), base]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Every package a file reaches, through the files it imports. */
function packagesReached(start: string): Map<string, string> {
  const seen = new Set<string>();
  const packages = new Map<string, string>();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of importsOf(file)) {
      if (spec.startsWith(fromCore)) {
        const target = resolve(
          path.join(coreShared, 'index.ts'),
          `./${spec.slice(fromCore.length)}`,
        );
        if (target) queue.push(target);
        else packages.set(spec, path.relative(shared, file));
        continue;
      }
      if (!spec.startsWith('.')) {
        packages.set(spec, path.relative(shared, file));
        continue;
      }
      const target = resolve(file, spec);
      if (target) queue.push(target);
    }
  }
  return packages;
}

const node = new Set([
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
]);

describe('the launcher’s contract', () => {
  for (const file of [
    path.join(coreShared, 'core/launcherApi.ts'),
    path.join(shared, 'core/topics.ts'),
  ]) {
    test(`${path.basename(file)} reaches no Electron, Node or React`, () => {
      const reached = [...packagesReached(file)].filter(
        ([spec]) =>
          spec === 'electron' || spec.startsWith('react') || node.has(spec),
      );
      assert.deepEqual(reached, []);
    });
  }

  test('its methods are named under launcher', () => {
    assert.ok(launcherMethodNames.length > 30);
    for (const name of launcherMethodNames) {
      assert.match(name, /^launcher(\.[a-z][a-zA-Z0-9]*)+$/);
    }
    assert.equal(new Set(launcherMethodNames).size, launcherMethodNames.length);
  });

  test('its topics are the channels the page already listens on', () => {
    // The end of the wait for Full Disk Access, and what ⌘Z would undo
    // now, are heard on the app's own channels of those names, which the
    // core has no table for.
    const channels: readonly string[] = [
      ...Object.values(LAUNCHER_IPC),
      FILE_ACCESS_IPC.answer,
      UNDO_NEXT_IPC.changed,
    ];
    // These are for the launcher's screen in the app's main process (what
    // the core asks of it, Settings › Launcher, the menu bar's menu), or for
    // a launcher of its own that draws the search in the core's order, not
    // for the page. The core's colour schemes are for a Settings screen,
    // not the panel: the panel hears which scheme is in use from the app.
    // The menu bar's gauges are drawn beside the menu bar's icon, which
    // main draws, not the panel. The Activity Board's readings are for its
    // own window, which asks for them, not the panel. What the Top-Edge
    // Tray holds is for the tray, which main draws.
    const forMain = new Set([
      'launcher:settings',
      'launcher:menu',
      'launcher:screen',
      'launcher:detached',
      'launcher:native-results',
      'launcher:schemes',
      'launcher:gauges',
      'launcher:activity',
      'launcher:edge-tray',
    ]);
    for (const topic of launcherTopicNames) {
      if (forMain.has(topic)) continue;
      assert.ok(channels.includes(topic), topic);
    }
  });
});

describe('who may hear the launcher’s topics', () => {
  const grant: Principal = { kind: 'grant', grant: 'g1', name: 'An AI App' };

  test('each one needs the launcher scope', () => {
    for (const topic of launcherTopicNames) {
      assert.equal(topicScopes[topic], 'launcher');
      assert.ok(isTopic(topic));
    }
  });

  test('the app hears each one', () => {
    const app: Principal = { kind: 'app' };
    for (const topic of launcherTopicNames) {
      assert.ok(mayHear(app, scopesFor(app), topic), topic);
    }
  });

  const refused: [string, Principal, ReadonlySet<Scope>][] = [
    ['a grant with what grants may hold', grant, new Set(grantableScopes)],
    // Handed every scope by mistake: a grant still may never hold it.
    ['a grant handed every scope', grant, new Set(scopes)],
    [
      'the app, without the scope',
      { kind: 'app' },
      new Set(scopes.filter((scope) => scope !== 'launcher')),
    ],
    [
      'a launcher face without it',
      { kind: 'launcher' },
      new Set(['catalog.read']),
    ],
  ];
  for (const [who, principal, held] of refused) {
    test(`refused: ${who}`, () => {
      for (const topic of launcherTopicNames) {
        assert.equal(mayHear(principal, held, topic), false, topic);
      }
    });
  }

  test('a name that isn’t a topic is heard by nobody', () => {
    const app: Principal = { kind: 'app' };
    for (const topic of [
      'launcher:anything',
      'toString',
      '__proto__',
      'constructor',
      '',
      42,
      null,
    ]) {
      assert.equal(isTopic(topic), false, String(topic));
      assert.equal(mayHear(app, new Set(scopes), topic), false, String(topic));
    }
  });
});
