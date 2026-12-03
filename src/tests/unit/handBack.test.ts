// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { handBack } from '../../main/launcher/screen/handBack';
import { launcherPaths } from '../../main/launcher/service/windowActions';
import { isLauncherKey } from '../../renderer/components/useOpenLauncher';
import {
  handBackLabel,
  handBackName,
  handBackShown,
} from 'offlane-core/shared/launcher/window';

const OWN = 'com.example.offlane';
const JOB = '0b7a5d3c-1111-4222-8333-944455556666';

describe('back to the app a tool was opened from', () => {
  test('named only where the launcher knew it', () => {
    assert.equal(
      handBackName({ bundleId: 'com.apple.Safari', name: 'Safari' }, OWN),
      'Safari',
    );
    assert.equal(handBackLabel('Safari'), 'Back to Safari');
    // Not known: only "Back".
    assert.equal(handBackName(null, OWN), '');
    assert.equal(handBackName({ bundleId: 'x', name: ' ' }, OWN), '');
    assert.equal(handBackName({ bundleId: 'x', name: 'a\u0007b' }, OWN), '');
    assert.equal(handBackLabel(''), 'Back');
    // From Offlane's own window: nowhere to go back to.
    assert.equal(handBackName({ bundleId: OWN, name: 'Offlane' }, OWN), null);
  });

  test('offered once a run is done, and none still going', () => {
    assert.equal(handBackShown('Safari', ['done']), true);
    assert.equal(handBackShown('', ['done', 'failed']), true);
    assert.equal(handBackShown('Safari', ['done', 'running']), false);
    assert.equal(handBackShown('Safari', ['failed']), false);
    assert.equal(handBackShown('Safari', []), false);
    assert.equal(handBackShown(null, ['done']), false);
    assert.equal(handBackShown(undefined, ['done']), false);
  });

  test('hides Offlane only while the person is in its window', async () => {
    const done: string[] = [];
    let focused = true;
    const deps = {
      focused: () => focused,
      hide: () => void done.push('hide'),
      knownJob: (id: string) => id === JOB,
      copyResult: async (id: string) => void done.push(`copy ${id}`),
    };
    await handBack(JOB, deps);
    assert.deepEqual(done, [`copy ${JOB}`, 'hide']);
    // Gone to another app meanwhile: left there.
    focused = false;
    await handBack(JOB, deps);
    assert.deepEqual(done, [`copy ${JOB}`, 'hide']);
  });

  test('a job it doesn’t know isn’t copied, but it still goes back', async () => {
    const done: string[] = [];
    const deps = {
      focused: () => true,
      hide: () => void done.push('hide'),
      knownJob: () => false,
      copyResult: async (id: string) => void done.push(`copy ${id}`),
    };
    await handBack('../../etc/passwd', deps);
    await handBack(JOB, deps);
    await handBack(undefined, deps);
    assert.deepEqual(done, ['hide', 'hide', 'hide']);
  });

  test('a result that can’t be copied doesn’t stop it going back', async () => {
    const done: string[] = [];
    await handBack(JOB, {
      focused: () => true,
      hide: () => void done.push('hide'),
      knownJob: () => true,
      copyResult: () => Promise.reject(new Error('gone')),
    });
    assert.deepEqual(done, ['hide']);
  });

  test('away while the result is taken: not hidden after all', async () => {
    const done: string[] = [];
    let focused = true;
    await handBack(JOB, {
      focused: () => focused,
      hide: () => void done.push('hide'),
      knownJob: () => true,
      copyResult: async () => {
        focused = false;
      },
    });
    assert.deepEqual(done, []);
  });
});

describe('⌘⇧K in the window', () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-k-')));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const made = path.join(dir, 'made.mov');
  writeFileSync(made, 'x');
  const page = path.join(dir, 'page.mov');
  writeFileSync(page, 'x');
  const deps = {
    filePath: (token: string) => (token === 'T' ? page : null),
    jobOutputs: (id: string) => (id === JOB ? [made] : []),
  };

  test('is ⌘⇧K alone, pressed once', () => {
    const press = { code: 'KeyK', metaKey: true, ctrlKey: false };
    const k = { ...press, altKey: false, shiftKey: true, repeat: false };
    assert.equal(isLauncherKey(k), true);
    assert.equal(isLauncherKey({ ...k, shiftKey: false }), false);
    assert.equal(isLauncherKey({ ...k, altKey: true }), false);
    assert.equal(isLauncherKey({ ...k, repeat: true }), false);
    assert.equal(isLauncherKey({ ...k, code: 'KeyL' }), false);
  });

  test('holds what the run made, else the page’s files', async () => {
    assert.deepEqual(
      await launcherPaths({ jobs: [JOB], files: [{ token: 'T' }] }, deps),
      [made],
    );
    // A run that made nothing: the page's files.
    assert.deepEqual(
      await launcherPaths(
        {
          jobs: ['00000000-0000-4000-8000-000000000000'],
          files: [{ token: 'T' }],
        },
        deps,
      ),
      [page],
    );
    assert.deepEqual(await launcherPaths({}, deps), []);
  });

  test('anything else from the page is refused', async () => {
    await assert.rejects(launcherPaths(null, deps));
    await assert.rejects(launcherPaths({ jobs: ['../x'] }, deps));
    await assert.rejects(launcherPaths({ jobs: 'x' }, deps));
    await assert.rejects(launcherPaths({ files: [{ token: 'forged' }] }, deps));
    await assert.rejects(
      launcherPaths({ files: [{ path: 'relative.mov' }] }, deps),
    );
  });
});
