import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  openAtLogin,
  setOpenAtLogin,
  startedAtLogin,
} from '../../main/launcher/screen/loginItem';

type Status = 'not-registered' | 'enabled' | 'requires-approval' | 'not-found';

/** A stand-in for Electron's app: what macOS answers, and what it does when
 *  asked to add or remove it. */
const fake = (
  status: Status,
  {
    isPackaged = true,
    wasOpenedAtLogin = false,
    added = 'enabled' as Status,
    removed = 'not-registered' as Status,
  } = {},
) => {
  const state = { status, asked: [] as unknown[] };
  return {
    state,
    isPackaged,
    getLoginItemSettings: () => ({
      status: state.status,
      openAtLogin: state.status === 'enabled',
      wasOpenedAtLogin,
      executableWillLaunchAtLogin: false,
      launchItems: [],
    }),
    setLoginItemSettings: (settings: { openAtLogin?: boolean }) => {
      state.asked.push(settings);
      state.status = settings.openAtLogin ? added : removed;
    },
  };
};

test('how it stands is what macOS says', () => {
  assert.equal(openAtLogin(fake('enabled')), 'on');
  assert.equal(openAtLogin(fake('requires-approval')), 'needs-approval');
  assert.equal(openAtLogin(fake('not-registered')), 'off');
  assert.equal(openAtLogin(fake('not-found')), 'off');
});

test('in development it is never touched', () => {
  const app = fake('not-registered', { isPackaged: false });
  assert.equal(openAtLogin(app), null);
  assert.throws(() => setOpenAtLogin(app, true), /installed app/);
  assert.deepEqual(app.state.asked, []);
});

test('turned on and off', () => {
  const app = fake('not-registered');
  setOpenAtLogin(app, true);
  assert.equal(openAtLogin(app), 'on');
  setOpenAtLogin(app, false);
  assert.equal(openAtLogin(app), 'off');
  assert.deepEqual(app.state.asked, [
    { openAtLogin: true, type: 'mainAppService' },
    { openAtLogin: false, type: 'mainAppService' },
  ]);
});

test('macOS may want it approved, which is not a failure', () => {
  const app = fake('not-registered', { added: 'requires-approval' });
  setOpenAtLogin(app, true);
  assert.equal(openAtLogin(app), 'needs-approval');
});

test('a silent refusal is said', () => {
  assert.throws(
    () => setOpenAtLogin(fake('not-found', { added: 'not-found' }), true),
    /didn’t add/,
  );
  assert.throws(
    () => setOpenAtLogin(fake('enabled', { removed: 'enabled' }), false),
    /didn’t remove/,
  );
});

test('started at login only if asked to be', () => {
  const opened = { wasOpenedAtLogin: true };
  assert.equal(startedAtLogin(fake('enabled', opened)), true);
  assert.equal(startedAtLogin(fake('enabled')), false);
  // It was open at logout, and macOS opened it again.
  assert.equal(startedAtLogin(fake('not-registered', opened)), false);
  assert.equal(
    startedAtLogin(fake('enabled', { ...opened, isPackaged: false })),
    false,
  );
});
