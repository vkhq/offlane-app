// SPDX-License-Identifier: GPL-3.0-or-later
// The usage config a build may carry: what the build workflow's script
// writes from its environment, what it refuses, that it never says a value
// aloud, and that Forge packages the file only when it is there. The
// values here are made up; no real measurement id or secret is ever in a
// test.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  USAGE_CONFIG as WRITTEN_AT,
  usageConfigFrom,
  writeUsageConfig,
} from '../../../scripts/ci/write-usage-config.mjs';
import { USAGE_CONFIG, usageConfigResources } from '../../build/usageConfig';

const root = path.resolve(__dirname, '..', '..', '..');
const script = path.join(root, 'scripts', 'ci', 'write-usage-config.mjs');

const ID = 'G-TEST';
const SECRET = 'test-secret';
const prod = { SIGN: 'true', GA_MEASUREMENT_ID: ID, GA_API_SECRET: SECRET };
const dev = {
  SIGN: 'false',
  GA_DEV_MEASUREMENT_ID: 'G-TESTDEV',
  GA_DEV_API_SECRET: 'test-secret-dev',
};

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const folder = () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'usage-config-')));
  dirs.push(dir);
  return dir;
};

/** Runs the script as the workflow does, in `cwd`, with only `env`. */
const run = (cwd: string, env: Record<string, string>) =>
  spawnSync(process.execPath, [script], {
    cwd,
    env: { PATH: process.env.PATH ?? '', ...env },
    encoding: 'utf8',
  });

describe('what the file holds', () => {
  test('a signed build gets the real property, as prod', () => {
    assert.deepEqual(usageConfigFrom(prod), {
      v: 1,
      measurementId: ID,
      apiSecret: SECRET,
      env: 'prod',
    });
  });

  test('an unsigned build gets the development property, as dev', () => {
    assert.deepEqual(usageConfigFrom(dev), {
      v: 1,
      measurementId: 'G-TESTDEV',
      apiSecret: 'test-secret-dev',
      env: 'dev',
    });
  });

  test('no values, no file', () => {
    assert.equal(usageConfigFrom({}), null);
    assert.equal(usageConfigFrom({ SIGN: 'true' }), null);
    assert.equal(
      usageConfigFrom({
        SIGN: 'true',
        GA_MEASUREMENT_ID: '',
        GA_API_SECRET: ' ',
      }),
      null,
    );
  });

  test('a signed build never takes the development property', () => {
    assert.equal(usageConfigFrom({ ...dev, SIGN: 'true' }), null);
    assert.equal(
      usageConfigFrom({ ...prod, ...dev, SIGN: 'true' })?.env,
      'prod',
    );
  });

  test('an unsigned build never takes the real property', () => {
    assert.equal(usageConfigFrom({ ...prod, SIGN: 'false' }), null);
    assert.equal(usageConfigFrom({ ...prod, SIGN: undefined }), null);
    // Only the workflow's own `true` counts as signed.
    assert.equal(usageConfigFrom({ ...prod, SIGN: 'TRUE' }), null);
    assert.equal(usageConfigFrom({ ...prod, SIGN: '1' }), null);
    assert.equal(
      usageConfigFrom({ ...prod, ...dev, SIGN: 'false' })?.measurementId,
      'G-TESTDEV',
    );
  });

  test('a pasted value’s spaces and line end are dropped', () => {
    assert.deepEqual(
      usageConfigFrom({
        SIGN: 'true',
        GA_MEASUREMENT_ID: ` ${ID}\n`,
        GA_API_SECRET: `${SECRET}\r\n`,
      }),
      usageConfigFrom(prod),
    );
  });
});

describe('what is refused', () => {
  const BAD_IDS = [
    'TEST',
    'g-test',
    'UA-12345-1',
    'G-abc',
    'G-TEST&api_secret=x',
    'G-TEST/../x',
    'G-TEST TEST',
    `G-${'A'.repeat(21)}`,
    'https://example.com/G-TEST',
  ];
  const BAD_SECRETS = [
    'short',
    'test secret',
    'test-secret&measurement_id=G-OTHER',
    'test-secret#x',
    'test/secret',
    'test-secret"',
    'a'.repeat(101),
  ];

  test('a measurement id not shaped G-…, without repeating it', () => {
    for (const id of BAD_IDS) {
      assert.throws(
        () => usageConfigFrom({ ...prod, GA_MEASUREMENT_ID: id }),
        (error: Error) => {
          assert.match(error.message, /^GA_MEASUREMENT_ID isn't a measurement/);
          assert.ok(!error.message.includes(id), id);
          assert.ok(!error.message.includes(SECRET));
          return true;
        },
        id,
      );
    }
    assert.throws(
      () => usageConfigFrom({ ...dev, GA_DEV_MEASUREMENT_ID: 'nope-1234' }),
      /^Error: GA_DEV_MEASUREMENT_ID isn't a measurement id/,
    );
  });

  test('an API secret that couldn’t be one, without repeating it', () => {
    for (const secret of BAD_SECRETS) {
      assert.throws(
        () => usageConfigFrom({ ...prod, GA_API_SECRET: secret }),
        (error: Error) => {
          assert.match(error.message, /^GA_API_SECRET isn't an API secret/);
          assert.ok(!error.message.includes(secret), secret);
          return true;
        },
        secret,
      );
    }
  });

  test('half a pair, naming the variable that is missing', () => {
    assert.throws(
      () => usageConfigFrom({ SIGN: 'true', GA_MEASUREMENT_ID: ID }),
      (error: Error) =>
        error.message.startsWith("GA_API_SECRET isn't set") &&
        !error.message.includes(ID),
    );
    assert.throws(
      () => usageConfigFrom({ SIGN: 'true', GA_API_SECRET: SECRET }),
      (error: Error) =>
        error.message.startsWith("GA_MEASUREMENT_ID isn't set") &&
        !error.message.includes(SECRET),
    );
    assert.throws(
      () => usageConfigFrom({ GA_DEV_API_SECRET: SECRET }),
      /^Error: GA_DEV_MEASUREMENT_ID isn't set/,
    );
  });
});

describe('writing the file', () => {
  test('with values: valid JSON of the agreed shape, at build/usage.json', () => {
    const dir = folder();
    assert.equal(writeUsageConfig(prod, dir), 'prod');
    const text = readFileSync(path.join(dir, 'build', 'usage.json'), 'utf8');
    const config = JSON.parse(text);
    assert.deepEqual(Object.keys(config).sort(), [
      'apiSecret',
      'env',
      'measurementId',
      'v',
    ]);
    assert.deepEqual(config, {
      v: 1,
      measurementId: ID,
      apiSecret: SECRET,
      env: 'prod',
    });
  });

  test('with none: nothing is written, not even the folder', () => {
    const dir = folder();
    assert.equal(writeUsageConfig({ SIGN: 'true' }, dir), null);
    assert.equal(existsSync(path.join(dir, 'build')), false);
  });

  test('a file left by an earlier build goes when this one has none', () => {
    const dir = folder();
    writeUsageConfig(prod, dir);
    assert.equal(writeUsageConfig({ SIGN: 'false' }, dir), null);
    assert.equal(existsSync(path.join(dir, 'build', 'usage.json')), false);
  });

  test('a refused value leaves no file, new or old', () => {
    const dir = folder();
    writeUsageConfig(prod, dir);
    assert.throws(() =>
      writeUsageConfig({ ...prod, GA_MEASUREMENT_ID: 'nope' }, dir),
    );
    assert.equal(existsSync(path.join(dir, 'build', 'usage.json')), false);
  });
});

describe('the script, run as the workflow runs it', () => {
  test('writes the file and prints neither value', () => {
    const dir = folder();
    const result = run(dir, prod);
    assert.equal(result.status, 0, result.stderr);
    const output = result.stdout + result.stderr;
    assert.ok(!output.includes(ID));
    assert.ok(!output.includes(SECRET));
    assert.match(result.stdout, /\(prod\)/);
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(dir, 'build', 'usage.json'), 'utf8')),
      { v: 1, measurementId: ID, apiSecret: SECRET, env: 'prod' },
    );
  });

  test('with no values it writes nothing and still succeeds', () => {
    const dir = folder();
    const result = run(dir, { SIGN: 'false' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(path.join(dir, 'build')), false);
  });

  test('a bad measurement id stops the build, unprinted, with no file', () => {
    const dir = folder();
    mkdirSync(path.join(dir, 'build'));
    writeFileSync(path.join(dir, 'build', 'usage.json'), '{}');
    const result = run(dir, { ...prod, GA_MEASUREMENT_ID: 'UA-98765-4' });
    assert.equal(result.status, 1);
    const output = result.stdout + result.stderr;
    assert.match(output, /GA_MEASUREMENT_ID isn't a measurement id/);
    assert.ok(!output.includes('UA-98765-4'));
    assert.ok(!output.includes(SECRET));
    assert.equal(existsSync(path.join(dir, 'build', 'usage.json')), false);
  });
});

describe('packaging', () => {
  test('the entry is there only when the file is', () => {
    const asked: string[] = [];
    assert.deepEqual(
      usageConfigResources((file) => {
        asked.push(file);
        return true;
      }),
      [path.join('build', 'usage.json')],
    );
    assert.deepEqual(asked, [path.join('build', 'usage.json')]);
    assert.deepEqual(
      usageConfigResources(() => false),
      [],
    );
  });

  test('Forge looks where the script writes, and packages what it finds', () => {
    assert.equal(USAGE_CONFIG, WRITTEN_AT);
    // A resource keeps its file name, so the app has Resources/usage.json.
    assert.equal(path.basename(USAGE_CONFIG), 'usage.json');
    const forge = readFileSync(path.join(root, 'forge.config.mts'), 'utf8');
    const resources = /extraResource: \[([^\]]*)\]/.exec(forge)?.[1] ?? '';
    assert.match(resources, /\.\.\.usageConfigResources\(\)/);
    // Never listed outright, which would stop a build that has no file.
    assert.doesNotMatch(resources, /['"`][^'"`\n]*usage\.json/);
  });

  test('the file never reaches the repository', () => {
    const ignored = readFileSync(path.join(root, '.gitignore'), 'utf8');
    assert.match(ignored, /^build\/usage\.json$/m);
    try {
      const tracked = execFileSync('git', ['ls-files', 'build/usage.json'], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      assert.equal(tracked.trim(), '');
    } catch {
      // No git here (a copy of the source without its history): the
      // ignore rule above is the check.
    }
  });

  test('the workflow hands the values over in the environment only', () => {
    const workflow = readFileSync(
      path.join(root, '.github', 'workflows', 'build.yml'),
      'utf8',
    );
    const step = /- name: Usage config\n([\s\S]*?)\n\n/.exec(workflow)?.[1];
    assert.ok(step);
    assert.match(step, /run: node scripts\/ci\/write-usage-config\.mjs$/);
    for (const name of [
      'GA_MEASUREMENT_ID',
      'GA_API_SECRET',
      'GA_DEV_MEASUREMENT_ID',
      'GA_DEV_API_SECRET',
    ]) {
      assert.ok(step.includes(`${name}: \${{ secrets.${name} }}`), name);
    }
    // Nowhere else, so never on a command line or in another step's log.
    assert.equal(workflow.match(/secrets\.GA_/g)?.length, 4);
    // Written before the app is made, so the signature covers it.
    assert.ok(
      workflow.indexOf('- name: Usage config') <
        workflow.indexOf('- name: Make'),
    );
  });
});
