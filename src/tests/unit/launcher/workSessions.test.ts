import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MAX_GOAL,
  MAX_LIST_NAME,
  type PastSession,
} from 'offlane-core/shared/launcher/workSessions';
import {
  deleteListRequest,
  endEarlyQuestion,
  endsEarly,
  historyRequest,
  listNote,
  nextBefore,
  pastNote,
  sessionCountdown,
  sessionMenuDetail,
  totalText,
  WORK_SESSION_LINKS,
  workSessionLineOf,
} from '../../../shared/launcher/workSessions';

const MINUTE = 60_000;

const line = {
  goal: 'Write the report',
  list: 'Distractions',
  onBreak: false,
  until: 50 * MINUTE,
  endsAt: 50 * MINUTE,
  left: 50 * MINUTE,
};

const past = (over: Partial<PastSession> = {}): PastSession => ({
  id: 'a',
  goal: 'Write the report',
  list: '',
  startedAt: 0,
  endedAt: 50 * MINUTE,
  planned: 50 * MINUTE,
  worked: 50 * MINUTE,
  breaks: 0,
  early: false,
  blocked: 0,
  ...over,
});

describe('the session the core says in the menu', () => {
  test('one the menu bar can draw is kept as it is', () => {
    assert.deepEqual(workSessionLineOf(line), line);
  });

  test('its words are cut to the core’s own longest', () => {
    const long = workSessionLineOf({
      ...line,
      goal: 'g'.repeat(5000),
      list: 'l'.repeat(5000),
    });
    assert.equal(long?.goal.length, MAX_GOAL);
    assert.equal(long?.list.length, MAX_LIST_NAME);
  });

  test('anything else is refused', () => {
    for (const bad of [
      null,
      'running',
      [],
      { ...line, goal: '' },
      { ...line, goal: 4 },
      { ...line, list: null },
      { ...line, onBreak: 'no' },
      { ...line, until: 'soon' },
      { ...line, endsAt: Number.NaN },
      { ...line, left: -1 },
      { ...line, left: Number.POSITIVE_INFINITY },
    ]) {
      assert.equal(workSessionLineOf(bad), undefined, JSON.stringify(bad));
    }
  });
});

describe('what the page sends', () => {
  test('a page of the history: from the start, or before a time', () => {
    assert.deepEqual(historyRequest(undefined), {});
    assert.deepEqual(historyRequest(null), {});
    assert.deepEqual(historyRequest(1234), { before: 1234 });
  });

  test('a time that isn’t one is refused', () => {
    for (const bad of ['1234', -1, 1.5, Number.NaN, 2 ** 60, {}]) {
      assert.throws(() => historyRequest(bad), /Invalid request/);
    }
  });

  test('a list to delete is named, no longer than a list’s name can be', () => {
    assert.deepEqual(deleteListRequest('Distractions'), {
      name: 'Distractions',
    });
    for (const bad of [
      undefined,
      4,
      '',
      '   ',
      'x'.repeat(MAX_LIST_NAME + 1),
      ['Distractions'],
    ]) {
      assert.throws(() => deleteListRequest(bad), /Invalid request/);
    }
  });
});

describe('the menu bar', () => {
  test('the links run the session’s own commands', () => {
    assert.deepEqual(WORK_SESSION_LINKS, {
      view: 'offlane://run/command:work-session',
      break: 'offlane://run/command:work-session-break',
      resume: 'offlane://run/command:work-session-resume',
      end: 'offlane://run/command:end-work-session',
    });
  });

  test('the countdown, to the end, or to a break’s end', () => {
    assert.equal(sessionCountdown(line, 0), '50:00');
    assert.equal(sessionCountdown(line, 49 * MINUTE + 1), '1:00');
    assert.equal(
      sessionCountdown({ ...line, onBreak: true, until: 5 * MINUTE }, 0),
      'Break 5:00',
    );
    // Past its end, nought, until the core ends it.
    assert.equal(sessionCountdown(line, 60 * MINUTE), '0:00');
  });

  test('the line under the goal', () => {
    assert.equal(
      sessionMenuDetail(line),
      '50 min left, keeping away Distractions',
    );
    assert.equal(sessionMenuDetail({ ...line, list: '' }), '50 min left');
    assert.equal(sessionMenuDetail({ ...line, onBreak: true }), 'On a break');
  });

  test('ending with work left asks, and keeping it is the default', () => {
    assert.equal(endsEarly(line), true);
    assert.equal(endsEarly({ ...line, left: 0 }), false);
    const asked = endEarlyQuestion({ ...line, left: 85 * MINUTE });
    assert.equal(asked.message, 'End the work session early?');
    assert.equal(asked.detail, '1 h 25 min left of: Write the report');
    assert.deepEqual(asked.buttons, ['End Session', 'Keep Working']);
  });
});

describe('Settings', () => {
  test('the time kept', () => {
    assert.equal(
      totalText({ sessions: 0, completed: 0, worked: 0 }),
      'None yet',
    );
    assert.equal(
      totalText({ sessions: 1, completed: 1, worked: 40 * MINUTE }),
      '1 session, 40 min',
    );
    assert.equal(
      totalText({ sessions: 3, completed: 2, worked: 130 * MINUTE }),
      '3 sessions, 2 h 10 min',
    );
  });

  test('what a list keeps away', () => {
    assert.equal(
      listNote({
        name: 'Distractions',
        mode: 'block',
        apps: [{ bundleId: 'com.example.chat', name: 'Chat' }],
        sites: ['example.com', 'example.org'],
      }),
      'Block These: 1 app, 2 sites',
    );
    assert.equal(
      listNote({ name: 'Writing', mode: 'allow', apps: [], sites: [] }),
      'Allow Only These: 0 apps, 0 sites',
    );
  });

  test('a past session', () => {
    assert.equal(pastNote(past()), 'Kept 50 min of 50 min');
    assert.equal(
      pastNote(
        past({ worked: 20 * MINUTE, list: 'Distractions', early: true }),
      ),
      'Kept 20 min of 50 min, with Distractions, ended early',
    );
  });

  test('the next page starts before the oldest shown', () => {
    assert.equal(nextBefore([]), undefined);
    assert.equal(
      nextBefore([past({ endedAt: 9 }), past({ id: 'b', endedAt: 4 })]),
      4,
    );
  });
});
