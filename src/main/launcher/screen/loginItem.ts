// Opening Offlane at login: macOS keeps whether it does, not Offlane. No
// Electron import but its types, so unit tests can load it.
import type { App } from 'electron';

import type { OpenAtLogin } from 'offlane-core/shared/launcher/types';

type LoginApp = Pick<
  App,
  'isPackaged' | 'getLoginItemSettings' | 'setLoginItemSettings'
>;

const TYPE = 'mainAppService';

/** How it stands now. Null in development, where it would be Electron
 *  itself that opened. */
export function openAtLogin(app: LoginApp): OpenAtLogin | null {
  if (!app.isPackaged) return null;
  const { status } = app.getLoginItemSettings({ type: TYPE });
  if (status === 'enabled') return 'on';
  return status === 'requires-approval' ? 'needs-approval' : 'off';
}

/** Turns it on or off. Electron says nothing when macOS refuses, so how it
 *  then stands is looked at. */
export function setOpenAtLogin(app: LoginApp, on: boolean): void {
  if (!app.isPackaged) {
    throw new Error('Only the installed app can open at login');
  }
  app.setLoginItemSettings({ openAtLogin: on, type: TYPE });
  const now = openAtLogin(app);
  if (on && now === 'off') throw new Error('macOS didn’t add Offlane');
  if (!on && now === 'on') throw new Error('macOS didn’t remove Offlane');
}

/** Whether macOS opened it at login because it was asked to; not because it
 *  was open when the person logged out. */
export function startedAtLogin(app: LoginApp): boolean {
  return (
    app.isPackaged &&
    app.getLoginItemSettings({ type: TYPE }).wasOpenedAtLogin &&
    openAtLogin(app) === 'on'
  );
}
