// SPDX-License-Identifier: GPL-3.0-or-later
// The files that say how a ci/ branch's checks went: what they hold for
// each mix of finished, failed and still-running workflows, and how they
// reach the status branch. GitHub's answers here are saved ones, cut down
// to the fields that are read; the remote is a throwaway repository in a
// temporary folder. Nothing here talks to GitHub.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  LOG_LINES,
  STATUS_BRANCH,
  idOf,
  lastLines,
  logOf,
  report,
  runsOf,
  statusOf,
} from '../../../scripts/ci/ci-status.mjs';

const root = path.resolve(__dirname, '..', '..', '..');
const script = path.join(root, 'scripts', 'ci', 'ci-status.mjs');

// Git as the workflow's runner has it: a name to commit with, and nothing
// of this machine's own settings.
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
});

const REPOSITORY = 'example/app';
const ID = '3fa91c0b2e';
const BRANCH = `ci/${ID}`;
const OTHER = '0123456789';

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const folder = () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'ci-status-test-')));
  dirs.push(dir);
  return dir;
};

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** A remote with `main` and the given ci/ branches, each one commit above
 *  it, and a checkout of `main` beside it, as the workflow has. */
const remoteWith = (...branches: string[]) => {
  const dir = folder();
  const origin = path.join(dir, 'origin.git');
  const seed = path.join(dir, 'seed');
  const checkout = path.join(dir, 'checkout');
  git(dir, 'init', '--quiet', '--bare', '-b', 'main', origin);
  git(dir, 'init', '--quiet', '-b', 'main', seed);
  git(seed, 'commit', '--quiet', '--allow-empty', '-m', 'First');
  git(seed, 'push', '--quiet', origin, 'main');
  const tips: Record<string, string> = {};
  for (const branch of branches) {
    git(seed, 'checkout', '--quiet', '-b', branch, 'main');
    git(seed, 'commit', '--quiet', '--allow-empty', '-m', `Work on ${branch}`);
    git(seed, 'push', '--quiet', origin, branch);
    tips[branch] = git(seed, 'rev-parse', 'HEAD');
  }
  git(dir, 'clone', '--quiet', origin, checkout);
  return { origin, seed, checkout, tips };
};

/** The status branch's file names, or null when the branch isn't there. */
const published = (origin: string) => {
  try {
    return git(origin, 'ls-tree', '--name-only', STATUS_BRANCH)
      .split('\n')
      .toSorted();
  } catch {
    return null;
  }
};
const fileOf = (origin: string, name: string) =>
  git(origin, 'show', `${STATUS_BRANCH}:${name}`);
const commitsOn = (origin: string) =>
  Number(git(origin, 'rev-list', '--count', STATUS_BRANCH));

/** One run as GitHub lists it. */
const run = (
  commit: string,
  name: string,
  id: number,
  conclusion: string | null,
  more: Record<string, unknown> = {},
) => ({
  id,
  name,
  head_branch: BRANCH,
  head_sha: commit,
  event: 'push',
  status: conclusion === null ? 'in_progress' : 'completed',
  conclusion,
  html_url: `https://github.com/${REPOSITORY}/actions/runs/${id}`,
  updated_at: `2026-01-02T03:04:${String(id % 60).padStart(2, '0')}Z`,
  head_repository: { full_name: REPOSITORY },
  ...more,
});

/** A stand-in for GitHub's CLI that answers from saved runs and logs, and
 *  remembers what it was asked. */
const ghWith = (runs: unknown[], logs: Record<number, string> = {}) => {
  const asked: string[][] = [];
  const gh = (args: string[]) => {
    asked.push(args);
    if (args[0] === 'api')
      return JSON.stringify({ total_count: runs.length, workflow_runs: runs });
    const log = logs[Number(args[2])];
    if (log === undefined) throw new Error('no log');
    return log;
  };
  return { gh, asked };
};

/** A job's failing log as `gh run view --log-failed` prints it. */
const logLines = (job: string, count: number) =>
  Array.from(
    { length: count },
    (_, i) => `${job}\tUnit tests\tline ${i + 1}`,
  ).join('\n');

describe('which branches and runs count', () => {
  test('only ci/ and ten hex digits is a ci/ branch', () => {
    assert.equal(idOf(BRANCH), ID);
    for (const not of [
      'main',
      'ci/',
      'ci/3fa91c0b2',
      'ci/3FA91C0B2E',
      `ci/${ID}/x`,
      `x/ci/${ID}`,
    ]) {
      assert.equal(idOf(not), null, not);
    }
    assert.equal(idOf(`ci/../${ID}`), null);
  });

  test("another branch's, another commit's and a fork's runs are left out", () => {
    const commit = 'a'.repeat(40);
    const answer = {
      workflow_runs: [
        run(commit, 'Native', 2, 'success'),
        run(commit, 'Checks', 1, 'success'),
        run(commit, 'Checks', 3, 'failure', { head_branch: 'other' }),
        run('b'.repeat(40), 'Checks', 4, 'failure'),
        run(commit, 'Checks', 5, 'failure', {
          head_repository: { full_name: 'someone/app' },
        }),
        run(commit, 'Checks', 6, 'failure', { event: 'pull_request' }),
      ],
    };
    const runs = runsOf(answer, {
      repository: REPOSITORY,
      branch: BRANCH,
      commit,
    });
    assert.deepEqual(
      runs.map((r) => r.id),
      [1, 2],
    );
  });
});

describe('what the status says', () => {
  const commit = 'a'.repeat(40);
  const of = (runs: unknown[]) => statusOf({ branch: BRANCH, commit, runs });

  test('every run green is success', () => {
    assert.deepEqual(of([run(commit, 'Checks', 1, 'success')]), {
      branch: BRANCH,
      commit,
      result: 'success',
      time: '2026-01-02T03:04:01Z',
      workflows: [
        {
          name: 'Checks',
          result: 'success',
          url: `https://github.com/${REPOSITORY}/actions/runs/1`,
        },
      ],
    });
  });

  test('failed, cancelled and timed out are all failure', () => {
    for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped']) {
      const status = of([
        run(commit, 'Checks', 1, 'success'),
        run(commit, 'Native', 2, conclusion),
      ]);
      assert.equal(status?.result, 'failure', conclusion);
      assert.equal(status?.workflows[1].result, conclusion);
      assert.equal(status?.time, '2026-01-02T03:04:02Z');
    }
  });

  test('nothing to say with no run, or while one is going or queued', () => {
    assert.equal(of([]), null);
    assert.equal(
      of([run(commit, 'Checks', 1, 'success'), run(commit, 'Native', 2, null)]),
      null,
    );
    assert.equal(
      of([run(commit, 'Checks', 1, null, { status: 'queued' })]),
      null,
    );
  });
});

describe('what the log holds', () => {
  test('the last lines of each job, in order', () => {
    const log = `${logLines('checks', LOG_LINES + 50)}\n${logLines('build', 3)}\n`;
    const lines = lastLines(log).split('\n');
    assert.equal(lines.length, LOG_LINES + 3);
    assert.equal(lines[0], 'checks\tUnit tests\tline 51');
    assert.equal(
      lines[LOG_LINES - 1],
      `checks\tUnit tests\tline ${LOG_LINES + 50}`,
    );
    assert.equal(lines.at(-1), 'build\tUnit tests\tline 3');
  });

  test('each run that did not succeed is named, with or without a log', () => {
    const commit = 'a'.repeat(40);
    const runs = [
      run(commit, 'Checks', 1, 'failure'),
      run(commit, 'Native', 2, 'success'),
      run(commit, 'Build', 3, 'cancelled'),
    ];
    const { gh } = ghWith(runs, { 1: logLines('checks', 2) });
    const log = logOf(runs, (r) => gh(['run', 'view', String(r.id)]));
    assert.equal(
      log,
      [
        `== Checks: failure (https://github.com/${REPOSITORY}/actions/runs/1)`,
        'checks\tUnit tests\tline 1',
        'checks\tUnit tests\tline 2',
        '',
        `== Build: cancelled (https://github.com/${REPOSITORY}/actions/runs/3)`,
        'No log of failing steps for this run.',
        '',
      ].join('\n'),
    );
  });
});

describe('what reaches the status branch', () => {
  const told = (
    at: ReturnType<typeof remoteWith>,
    runs: unknown[],
    logs: Record<number, string> = {},
    more: { commit?: string; beforePush?: () => void } = {},
  ) => {
    const { gh, asked } = ghWith(runs, logs);
    const said = report({
      repository: REPOSITORY,
      branch: BRANCH,
      commit: more.commit ?? at.tips[BRANCH],
      cwd: at.checkout,
      gh,
      beforePush: more.beforePush,
    });
    return { said, asked };
  };

  test('all green: the json alone', () => {
    const at = remoteWith(BRANCH);
    const commit = at.tips[BRANCH];
    const { said, asked } = told(at, [run(commit, 'Checks', 1, 'success')]);
    assert.equal(said, `${ID}.json written: success.`);
    assert.deepEqual(published(at.origin), [`${ID}.json`]);
    const status = JSON.parse(fileOf(at.origin, `${ID}.json`));
    assert.equal(status.commit, commit);
    assert.equal(status.result, 'success');
    assert.deepEqual(asked, [
      [
        'api',
        `repos/${REPOSITORY}/actions/runs?head_sha=${commit}&per_page=100`,
      ],
    ]);
    // The checkout itself is as it was.
    assert.equal(git(at.checkout, 'status', '--porcelain'), '');
    assert.equal(git(at.checkout, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  });

  test('one failed: the json and the log of the failed run only', () => {
    const at = remoteWith(BRANCH);
    const commit = at.tips[BRANCH];
    const runs = [
      run(commit, 'Checks', 1, 'failure'),
      run(commit, 'Native', 2, 'success'),
    ];
    const { said, asked } = told(at, runs, {
      1: logLines('checks', LOG_LINES + 5),
    });
    assert.equal(said, `${ID}.json and ${ID}.log written: failure.`);
    assert.deepEqual(published(at.origin), [`${ID}.json`, `${ID}.log`]);
    const status = JSON.parse(fileOf(at.origin, `${ID}.json`));
    assert.equal(status.result, 'failure');
    assert.deepEqual(
      status.workflows.map((w: { name: string; result: string }) => [
        w.name,
        w.result,
      ]),
      [
        ['Checks', 'failure'],
        ['Native', 'success'],
      ],
    );
    const log = fileOf(at.origin, `${ID}.log`).split('\n');
    assert.equal(log.length, LOG_LINES + 1);
    assert.match(log[0], /^== Checks: failure \(/);
    assert.equal(log[1], 'checks\tUnit tests\tline 6');
    assert.deepEqual(asked[1], [
      'run',
      'view',
      '1',
      '--repo',
      REPOSITORY,
      '--log-failed',
    ]);
    assert.equal(asked.length, 2);
  });

  test('one still running: nothing written', () => {
    const at = remoteWith(BRANCH);
    const commit = at.tips[BRANCH];
    const { said } = told(at, [
      run(commit, 'Checks', 1, 'failure'),
      run(commit, 'Native', 2, null),
    ]);
    assert.match(said, /still going: nothing written/);
    assert.equal(published(at.origin), null);
  });

  test('a second workflow is waited for when it ran, and not missed when it did not', () => {
    const at = remoteWith(BRANCH);
    const commit = at.tips[BRANCH];
    told(at, [
      run(commit, 'Checks', 1, 'success'),
      run(commit, 'Native', 2, null),
    ]);
    assert.equal(published(at.origin), null);
    told(at, [
      run(commit, 'Checks', 1, 'success'),
      run(commit, 'Native', 2, 'success'),
    ]);
    const both = JSON.parse(fileOf(at.origin, `${ID}.json`));
    assert.deepEqual(
      both.workflows.map((w: { name: string }) => w.name),
      ['Checks', 'Native'],
    );

    const alone = remoteWith(BRANCH);
    told(alone, [run(alone.tips[BRANCH], 'Checks', 1, 'success')]);
    const one = JSON.parse(fileOf(alone.origin, `${ID}.json`));
    assert.equal(one.result, 'success');
    assert.deepEqual(
      one.workflows.map((w: { name: string }) => w.name),
      ['Checks'],
    );
  });

  test('no run, another branch, or a commit that is no longer the tip: nothing written', () => {
    const at = remoteWith(BRANCH);
    const old = at.tips[BRANCH];
    assert.match(told(at, []).said, /No run for/);

    git(at.seed, 'commit', '--quiet', '--allow-empty', '-m', 'More');
    git(at.seed, 'push', '--quiet', at.origin, BRANCH);
    const late = told(
      at,
      [run(old, 'Checks', 1, 'cancelled')],
      {},
      { commit: old },
    );
    assert.match(late.said, /no longer at/);
    assert.deepEqual(late.asked, []);

    const { gh, asked } = ghWith([]);
    const said = report({
      repository: REPOSITORY,
      branch: 'main',
      commit: old,
      cwd: at.checkout,
      gh,
    });
    assert.match(said, /isn't a ci\/ branch/);
    assert.deepEqual(asked, []);
    assert.equal(published(at.origin), null);
  });

  test('each update replaces the one commit; green takes the old log away', () => {
    const at = remoteWith(BRANCH);
    const commit = at.tips[BRANCH];
    told(at, [run(commit, 'Checks', 1, 'failure')], {
      1: logLines('checks', 1),
    });
    assert.deepEqual(published(at.origin), [`${ID}.json`, `${ID}.log`]);
    // The same run, run again on GitHub, now green.
    told(at, [run(commit, 'Checks', 1, 'success')]);
    assert.deepEqual(published(at.origin), [`${ID}.json`]);
    assert.equal(commitsOn(at.origin), 1);
    assert.equal(
      git(at.origin, 'log', '-1', '--format=%s', STATUS_BRANCH),
      'Results of ci/ branches',
    );
  });

  test("other branches' files stay while the branch lives, and go with it", () => {
    const at = remoteWith(BRANCH, `ci/${OTHER}`);
    const commit = at.tips[BRANCH];
    // What an earlier run left: the other branch's files, a gone branch's,
    // and a file that isn't this script's.
    git(at.seed, 'checkout', '--quiet', '--orphan', STATUS_BRANCH);
    for (const name of [
      `${OTHER}.json`,
      `${OTHER}.log`,
      'ffffffffff.json',
      'ffffffffff.log',
      'NOTE',
    ]) {
      writeFileSync(path.join(at.seed, name), 'kept\n');
    }
    git(at.seed, 'add', '.');
    git(at.seed, 'commit', '--quiet', '-m', 'Earlier');
    git(at.seed, 'push', '--quiet', at.origin, STATUS_BRANCH);

    told(at, [run(commit, 'Checks', 1, 'success')]);
    assert.deepEqual(
      published(at.origin),
      [`${ID}.json`, `${OTHER}.json`, `${OTHER}.log`, 'NOTE'].toSorted(),
    );
    assert.equal(fileOf(at.origin, `${OTHER}.log`), 'kept');
    assert.equal(commitsOn(at.origin), 1);

    git(at.origin, 'update-ref', '-d', `refs/heads/ci/${OTHER}`);
    told(at, [run(commit, 'Checks', 1, 'success')]);
    assert.deepEqual(published(at.origin), [`${ID}.json`, 'NOTE'].toSorted());
  });

  test('another run got there first: tried again on what is there now', () => {
    const at = remoteWith(BRANCH, `ci/${OTHER}`);
    const commit = at.tips[BRANCH];
    let pushes = 0;
    const beforePush = () => {
      pushes += 1;
      if (pushes > 1) return;
      git(at.seed, 'checkout', '--quiet', '--orphan', STATUS_BRANCH);
      writeFileSync(path.join(at.seed, `${OTHER}.json`), 'theirs\n');
      git(at.seed, 'add', '.');
      git(at.seed, 'commit', '--quiet', '-m', 'Theirs');
      git(at.seed, 'push', '--quiet', at.origin, STATUS_BRANCH);
    };
    told(at, [run(commit, 'Checks', 1, 'success')], {}, { beforePush });
    assert.equal(pushes, 2);
    assert.deepEqual(
      published(at.origin),
      [`${ID}.json`, `${OTHER}.json`].toSorted(),
    );
    assert.equal(fileOf(at.origin, `${OTHER}.json`), 'theirs');
    assert.equal(commitsOn(at.origin), 1);
  });
});

describe('run as the workflow runs it', () => {
  test('asks gh on the PATH and writes the files', () => {
    const at = remoteWith(BRANCH);
    const commit = at.tips[BRANCH];
    const bin = path.join(folder(), 'bin');
    mkdirSync(bin);
    const answer = path.join(bin, 'runs.json');
    writeFileSync(
      answer,
      JSON.stringify({ workflow_runs: [run(commit, 'Checks', 1, 'failure')] }),
    );
    // A gh that knows two questions: the runs of a commit, and a run's log.
    writeFileSync(
      path.join(bin, 'gh'),
      `#!/bin/sh\nif [ "$1" = api ]; then cat "${answer}"; else printf 'checks\\tUnit tests\\tboom\\n'; fi\n`,
    );
    chmodSync(path.join(bin, 'gh'), 0o755);
    const done = spawnSync(process.execPath, [script, BRANCH, commit], {
      cwd: at.checkout,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
        GITHUB_REPOSITORY: REPOSITORY,
      },
      encoding: 'utf8',
    });
    assert.equal(done.status, 0, done.stderr);
    assert.equal(
      done.stdout.trim(),
      `${ID}.json and ${ID}.log written: failure.`,
    );
    assert.match(fileOf(at.origin, `${ID}.log`), /\nchecks\tUnit tests\tboom$/);
  });

  test('without a branch, a commit or a repository it stops', () => {
    const done = spawnSync(process.execPath, [script, BRANCH], {
      env: { PATH: process.env.PATH ?? '' },
      encoding: 'utf8',
    });
    assert.equal(done.status, 2);
    assert.match(done.stderr, /Usage/);
  });
});
