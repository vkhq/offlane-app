// SPDX-License-Identifier: GPL-3.0-or-later
// Where main finds the core it runs, and that main only ever loads the
// core's built file, never a second copy bundled into its own.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  coreDir,
  devUserData,
  launcherNativeFile,
  loadCore,
  toolkitTarget,
} from '../../../main/core';

const mainDir =
  '/Applications/Offlane.app/Contents/Resources/app.asar/.webpack/main';
const own =
  '/Applications/Offlane.app/Contents/Resources/app.asar/.webpack/core';

describe('the data folder while developing', () => {
  const appData = '/Users/someone/Library/Application Support';

  test('npm run dev keeps its own, apart from the installed app', () => {
    assert.equal(
      devUserData(false, { OFFLANE_DEV_DATA: '1' }, appData),
      path.join(appData, 'Offlane Dev'),
    );
  });

  test('otherwise, and always when packaged, Electron’s own is kept', () => {
    assert.equal(devUserData(false, {}, appData), null);
    assert.equal(
      devUserData(false, { OFFLANE_DEV_DATA: 'yes' }, appData),
      null,
    );
    assert.equal(devUserData(true, { OFFLANE_DEV_DATA: '1' }, appData), null);
  });
});

describe('where the core is loaded from', () => {
  test('a packaged app runs only its own copy, whatever it is told', () => {
    for (const checkout of ['/tmp/evil-core', '../core', ' ']) {
      assert.equal(
        coreDir({
          isPackaged: true,
          mainDir,
          env: { OFFLANE_CORE_DIR: checkout },
          cwd: '/',
        }),
        own,
      );
    }
  });

  test('while developing, a checkout of the core is run from its dist', () => {
    assert.equal(
      coreDir({
        isPackaged: false,
        mainDir,
        env: { OFFLANE_CORE_DIR: '../offlane-core-dev' },
        cwd: '/Users/someone/code/offlane-dev',
      }),
      '/Users/someone/code/offlane-core-dev/dist',
    );
    assert.equal(
      coreDir({
        isPackaged: false,
        mainDir,
        env: { OFFLANE_CORE_DIR: ' /Users/someone/core ' },
        cwd: '/',
      }),
      '/Users/someone/core/dist',
    );
  });

  test('while developing, none or a blank one is the build’s own copy', () => {
    for (const env of [
      {},
      { OFFLANE_CORE_DIR: '' },
      { OFFLANE_CORE_DIR: '  ' },
    ]) {
      assert.equal(coreDir({ isPackaged: false, mainDir, env, cwd: '/' }), own);
    }
  });

  test('its launcher part is the one the core was built with', () => {
    assert.equal(launcherNativeFile(own), `${own}/native/launcher_native.node`);
  });
});

describe('loading the core', () => {
  test('requires its file from the folder given', () => {
    const loaded: string[] = [];
    const core = loadCore(
      '/x/core',
      (file) => {
        loaded.push(file);
        return { coreVersion: '1.1.0' };
      },
      () => true,
    );
    assert.deepEqual(loaded, ['/x/core/core.js']);
    assert.deepEqual(core, { coreVersion: '1.1.0' });
  });

  test('says what to do when it isn’t built, and loads nothing', () => {
    const loaded: string[] = [];
    assert.throws(
      () =>
        loadCore(
          '/x/core',
          (file) => void loaded.push(file),
          () => false,
        ),
      /isn’t built at \/x\/core: run npm run build in the core, or unset OFFLANE_CORE_DIR/,
    );
    assert.deepEqual(loaded, []);
  });
});

test('toolkits are for this kind of Mac, named as the core names them', () => {
  assert.equal(toolkitTarget('darwin', 'arm64'), 'mac-arm64');
  assert.equal(toolkitTarget('darwin', 'x64'), 'mac-x64');
  assert.equal(toolkitTarget('linux', 'x64'), 'linux-x64');
});

/** Every TypeScript file under `dir`. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(at);
    return /\.tsx?$/.test(entry.name) ? [at] : [];
  });
}

test('main takes only types from the core’s build, never its code', () => {
  // A value imported from there would be bundled into main: a second core,
  // with its own state, beside the one main loads.
  const main = path.resolve(import.meta.dirname, '../../../main');
  const found: string[] = [];
  for (const file of sources(main)) {
    const text = readFileSync(file, 'utf8');
    const statements = text.match(
      /^(?:import|export)\b[^;]*?from\s+'offlane-core\/dist[^']*'/gms,
    );
    for (const statement of statements ?? []) {
      if (!/^(?:import|export)\s+type\b/.test(statement)) {
        found.push(`${path.relative(main, file)}: ${statement}`);
      }
    }
    if (/\brequire\(\s*'offlane-core/.test(text)) {
      found.push(`${path.relative(main, file)}: require`);
    }
  }
  assert.deepEqual(found, []);
});
