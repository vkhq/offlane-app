// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Support: what the page is told of the diagnostics file, what
// the form refuses, and the page's requests, checked before the core is
// asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { FEEDBACK_LONGEST } from 'offlane-core/shared/diagnostics/feedback';

import {
  FEEDBACK_UNDER_WAY,
  NO_DIAGNOSTICS,
  NO_FEEDBACK,
  registerSupportIpc,
  sendDiagnostics,
  sendFeedback,
} from '../../main/support';
import {
  diagnosticsDoneWords,
  feedbackDoneWords,
  feedbackProblem,
  fileNameOf,
  roomWords,
  SUPPORT_IPC,
} from '../../shared/support';

const ZIP = 'Offlane Diagnostics 2026-12-07 10.42.zip';

/** A core that answers from a table, noting what it was asked. */
function fakeCore(answers: Record<string, unknown>) {
  const asked: { method: string; params: unknown }[] = [];
  const call = async (method: string, params?: unknown) => {
    asked.push({ method, params });
    if (!Object.hasOwn(answers, method)) throw new Error('No method');
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { call, asked };
}

describe('what Settings › Support says', () => {
  test('the file’s name is passed on, and never a folder', () => {
    assert.equal(fileNameOf({ name: ZIP }), ZIP);
    assert.equal(fileNameOf({ name: ZIP, file: '/Users/someone/x.zip' }), ZIP);
    for (const bad of [
      null,
      undefined,
      ZIP,
      [],
      {},
      { name: null },
      { name: 7 },
      { name: '' },
      { name: `/Users/someone/Downloads/${ZIP}` },
      { name: `..\\${ZIP}` },
      { name: `a\nb.zip` },
      { name: 'x'.repeat(201) },
    ]) {
      assert.equal(fileNameOf(bad), null);
    }
  });

  test('the form says what to change before anything is asked', () => {
    assert.equal(feedbackProblem('It works well.', ''), null);
    assert.equal(feedbackProblem('It works well.', ' a@example.com '), null);
    assert.match(feedbackProblem('', '') ?? '', /few words/);
    assert.match(feedbackProblem('  \n ', '') ?? '', /few words/);
    assert.match(
      feedbackProblem('x'.repeat(FEEDBACK_LONGEST + 1), '') ?? '',
      /too long/,
    );
    for (const email of ['a', 'a@b', 'a b@example.com', 'a@example.com, b']) {
      assert.match(feedbackProblem('Hello', email) ?? '', /email address/);
    }
  });

  test('room left is said only near the end', () => {
    assert.equal(roomWords(''), '');
    assert.equal(roomWords('x'.repeat(FEEDBACK_LONGEST - 501)), '');
    assert.equal(
      roomWords('x'.repeat(FEEDBACK_LONGEST - 500)),
      '500 characters left',
    );
    assert.equal(
      roomWords('x'.repeat(FEEDBACK_LONGEST - 1)),
      '1 character left',
    );
    assert.equal(roomWords('x'.repeat(FEEDBACK_LONGEST)), '0 characters left');
    assert.equal(
      roomWords('x'.repeat(FEEDBACK_LONGEST + 1)),
      'Too long by 1 character',
    );
    assert.equal(
      roomWords('x'.repeat(FEEDBACK_LONGEST + 30)),
      'Too long by 30 characters',
    );
  });

  test('its words when done', () => {
    assert.equal(
      diagnosticsDoneWords(ZIP),
      `Saved in Downloads as “${ZIP}”. Finder is showing it.`,
    );
    assert.equal(
      feedbackDoneWords(null),
      'Your email app has the message, ready to send.',
    );
    assert.match(feedbackDoneWords(ZIP), new RegExp(`Attach “${ZIP}”`));
  });
});

describe('Settings › Support’s requests', () => {
  test('Send Diagnostics asks the core and answers the name alone', async () => {
    const { call, asked } = fakeCore({
      'diagnostics.send': {
        name: ZIP,
        file: `/Users/someone/Downloads/${ZIP}`,
      },
    });
    assert.equal(await sendDiagnostics(call), ZIP);
    assert.deepEqual(asked, [
      { method: 'diagnostics.send', params: undefined },
    ]);
  });

  test('a core that made no file, or went, is said so', async () => {
    for (const answer of [null, {}, { name: '/tmp/x.zip' }]) {
      const { call } = fakeCore({ 'diagnostics.send': answer });
      await assert.rejects(sendDiagnostics(call), { message: NO_DIAGNOSTICS });
    }
    const { call } = fakeCore({ 'feedback.send': null });
    await assert.rejects(
      sendFeedback(call, { text: 'Hello', email: null, diagnostics: false }),
      { message: NO_FEEDBACK },
    );
  });

  test('the core’s own refusal reaches the person as it is', async () => {
    const { call } = fakeCore({
      'diagnostics.send': new Error(
        'The diagnostics file couldn’t be saved in Downloads.',
      ),
    });
    await assert.rejects(sendDiagnostics(call), /saved in Downloads/);
  });

  test('Send Feedback hands on the form, tidied, with or without a file', async () => {
    const { call, asked } = fakeCore({ 'feedback.send': { name: null } });
    assert.equal(
      await sendFeedback(call, {
        text: '  It works well.  ',
        email: ' a@example.com ',
        diagnostics: false,
      }),
      null,
    );
    assert.deepEqual(asked, [
      {
        method: 'feedback.send',
        params: {
          text: 'It works well.',
          email: 'a@example.com',
          diagnostics: false,
        },
      },
    ]);
    const withFile = fakeCore({ 'feedback.send': { name: ZIP } });
    assert.equal(
      await sendFeedback(withFile.call, {
        text: 'Hello',
        email: null,
        diagnostics: true,
      }),
      ZIP,
    );
    assert.deepEqual(withFile.asked[0].params, {
      text: 'Hello',
      email: null,
      diagnostics: true,
    });
  });

  test('a form that isn’t one is refused before the core is asked', async () => {
    const { call, asked } = fakeCore({ 'feedback.send': { name: null } });
    for (const bad of [
      undefined,
      null,
      'Hello',
      ['Hello'],
      {},
      { text: '' },
      { text: 7 },
      { text: 'x'.repeat(FEEDBACK_LONGEST + 1) },
      { text: 'Hello', email: 'nobody' },
      { text: 'Hello', email: 7 },
      { text: 'Hello', diagnostics: 'yes' },
      { text: 'Hello', to: 'someone@example.com' },
      { text: 'Hello', file: '/etc/passwd' },
    ]) {
      await assert.rejects(sendFeedback(call, bad));
    }
    assert.deepEqual(asked, []);
  });

  /** The handlers as registered, with pages to ask from. */
  function setUp(call: (method: string, params?: unknown) => Promise<unknown>) {
    const handlers = new Map<
      string,
      (event: unknown, ...args: unknown[]) => unknown
    >();
    registerSupportIpc({
      ipcMain: {
        handle: (
          channel: string,
          fn: (event: unknown, ...args: unknown[]) => unknown,
        ) => void handlers.set(channel, fn),
      } as never,
      appOrigin: 'app://bundle/main_window',
      call,
    });
    const from = (url: string) => ({ senderFrame: { url }, sender: { id: 1 } });
    return {
      main: from('app://bundle/main_window/'),
      elsewhere: from('https://example.com/'),
      diagnostics: handlers.get(SUPPORT_IPC.diagnostics)!,
      feedback: handlers.get(SUPPORT_IPC.feedback)!,
    };
  }

  test('only the main window’s page is answered', async () => {
    const { call, asked } = fakeCore({
      'diagnostics.send': { name: ZIP },
      'feedback.send': { name: null },
    });
    const { main, elsewhere, diagnostics, feedback } = setUp(call);
    const form = { text: 'Hello', email: null, diagnostics: false };
    const forbidden = { ok: false, error: { message: 'Forbidden' } };
    assert.deepEqual(await diagnostics(elsewhere), forbidden);
    assert.deepEqual(await feedback(elsewhere, form), forbidden);
    assert.deepEqual(asked, []);
    assert.deepEqual(await diagnostics(main), { ok: true, value: ZIP });
    assert.deepEqual(await feedback(main, form), { ok: true, value: null });
    const refused = (await feedback(main, { text: '' })) as {
      ok: boolean;
      error?: { message: string };
    };
    assert.equal(refused.ok, false);
    assert.match(refused.error?.message ?? '', /few words/);
    assert.equal(asked.length, 2);
  });

  test('a failure never tells the page where things are kept', async () => {
    const { call } = fakeCore({
      'diagnostics.send': new Error(
        "ENOENT: no such file, open '/Users/someone/Library/Logs/Offlane/core.log'",
      ),
    });
    const { main, diagnostics } = setUp(call);
    const answer = (await diagnostics(main)) as {
      ok: boolean;
      error?: { message: string };
    };
    assert.equal(answer.ok, false);
    assert.equal(answer.error?.message.includes('/Users/'), false);
    assert.equal(answer.error?.message.includes('someone'), false);
  });

  test('one email at a time, and another once it has opened', async () => {
    let open: (answer: unknown) => void = () => {};
    let asked = 0;
    const call = (method: string) => {
      assert.equal(method, 'feedback.send');
      asked += 1;
      return new Promise<unknown>((resolve) => (open = resolve));
    };
    const { main, feedback } = setUp(call);
    const form = { text: 'Hello', email: null, diagnostics: false };
    const first = feedback(main, form);
    const second = (await feedback(main, form)) as {
      ok: boolean;
      error?: { message: string };
    };
    assert.equal(second.ok, false);
    assert.equal(second.error?.message, FEEDBACK_UNDER_WAY);
    assert.equal(asked, 1);
    open({ name: null });
    assert.deepEqual(await first, { ok: true, value: null });
    const again = feedback(main, form);
    // The form is checked, and the core asked, a moment after the request.
    await new Promise((resolve) => setImmediate(resolve));
    open({ name: null });
    assert.deepEqual(await again, { ok: true, value: null });
    assert.equal(asked, 2);
  });
});
