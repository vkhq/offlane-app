import assert from 'node:assert/strict';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  type CapabilitiesState,
  HelperCapabilities,
  STALE_AFTER_MS,
  nothingAvailable,
} from '../../../main/helper/capabilities';
import {
  HelperError,
  type HelperRun,
  HelperRunner,
} from '../../../main/helper/run';
import type { Capabilities } from '../../../shared/helper/protocol';

const mac: Capabilities = {
  macos: '26.4',
  text: { available: true, languages: ['en-US'] },
  subject: { available: true },
  speech: { available: true, languages: ['en-US'], installed: [] },
  translation: { available: true, languages: ['en', 'fr'] },
  model: { availability: 'available', contextSize: 4096 },
};

/** A run that answers from `answers` in turn, counting how often it was
 *  asked. */
function scripted(answers: (Capabilities | HelperError)[]) {
  let asked = 0;
  const run = (async () => {
    const answer = answers[Math.min(asked++, answers.length - 1)];
    if (answer instanceof HelperError) throw answer;
    return answer;
  }) as HelperRun;
  return { run, asked: () => asked };
}

describe('what this Mac can do', () => {
  test('unknown until asked, then known', async () => {
    const { run } = scripted([mac]);
    const caps = new HelperCapabilities({ run, now: () => 1000 });
    assert.deepEqual(caps.current, { status: 'unknown' });
    const states: CapabilitiesState['status'][] = [];
    caps.onChange((state) => states.push(state.status));
    assert.deepEqual(await caps.refresh(), mac);
    assert.deepEqual(caps.current, {
      status: 'known',
      value: mac,
      askedAt: 1000,
    });
    assert.deepEqual(states, ['checking', 'known']);
  });

  test('no helper is an answer: nothing is available', async () => {
    const { run } = scripted([new HelperError('unsupported-os', 'None.')]);
    const caps = new HelperCapabilities({ run });
    assert.deepEqual(await caps.refresh(), nothingAvailable());
    assert.equal(caps.current.status, 'known');
  });

  test('a failure with nothing known says so, never checking for ever', async () => {
    const { run } = scripted([new HelperError('failed', 'Crashed.')]);
    const caps = new HelperCapabilities({ run });
    assert.equal(await caps.refresh(), null);
    assert.deepEqual(caps.current, { status: 'failed' });
  });

  test('a failure later keeps the last answer', async () => {
    const { run } = scripted([mac, new HelperError('failed', 'Crashed.')]);
    let now = 0;
    const caps = new HelperCapabilities({ run, now: () => now });
    await caps.refresh();
    now = 5000;
    const states: string[] = [];
    caps.onChange((state) => states.push(state.status));
    assert.deepEqual(await caps.refresh(), mac);
    assert.deepEqual(caps.current, { status: 'known', value: mac, askedAt: 0 });
    // Never shown as checking while an answer is in hand.
    assert.ok(!states.includes('checking'));
  });

  test('asking twice at once asks once', async () => {
    const { run, asked } = scripted([mac]);
    const caps = new HelperCapabilities({ run });
    const [a, b] = await Promise.all([caps.refresh(), caps.refresh()]);
    assert.equal(asked(), 1);
    assert.deepEqual(a, b);
  });

  test('coming back asks again only once the answer is old', async () => {
    const { run, asked } = scripted([mac]);
    let now = 0;
    const caps = new HelperCapabilities({ run, now: () => now });
    await caps.refreshIfStale();
    assert.equal(asked(), 1);
    now = STALE_AFTER_MS - 1;
    await caps.refreshIfStale();
    assert.equal(asked(), 1);
    now = STALE_AFTER_MS;
    await caps.refreshIfStale();
    assert.equal(asked(), 2);
  });

  test('a listener that throws doesn’t stop the others', async () => {
    const { run } = scripted([mac]);
    const caps = new HelperCapabilities({ run });
    let heard = 0;
    caps.onChange(() => {
      throw new Error('mistake');
    });
    const stop = caps.onChange(() => heard++);
    await caps.refresh();
    assert.equal(heard, 2);
    stop();
    await caps.refresh();
    assert.equal(heard, 2);
  });
});

describe('what this Mac can do, from the fake helper', () => {
  const fake = path.resolve(__dirname, '../../fakes/helper.mjs');
  const runners: HelperRunner[] = [];
  after(() => runners.forEach((runner) => runner.stop()));

  function on(env: Record<string, string>) {
    const runner = new HelperRunner({
      program: () => ({ file: process.execPath, args: [fake] }),
      env,
    });
    runners.push(runner);
    return new HelperCapabilities({ run: runner.run });
  }

  test('Apple Intelligence turned off', async () => {
    const caps = on({ FAKE_HELPER_MODEL: 'not-enabled' });
    const value = await caps.refresh();
    assert.equal(value?.model.availability, 'not-enabled');
  });

  test('capabilities of the wrong shape are not believed', async () => {
    const caps = on({ FAKE_HELPER_CAPABILITIES: '{"macos":"27"}' });
    assert.equal(await caps.refresh(), null);
    assert.deepEqual(caps.current, { status: 'failed' });
  });
});
