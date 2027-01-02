// SPDX-License-Identifier: GPL-3.0-or-later
// Starting Offlane at login: macOS keeps whether it does, not Offlane.
//
// With the core in its own process, what starts at login is the core: a
// launch agent whose plist is sealed inside the app's bundle
// (Contents/Library/LaunchAgents), which starts `Offlane --core --login`.
// The core then opens the app with --background, so the launcher is ready
// with no window. With the core in the app's process (the way back), it is
// the app itself, as before, since a core started on its own beside it
// would be a second owner of the same data.
//
// Exactly one of the two may be on at a time. The one that doesn't fit how
// this run reaches the core is moved over to the one that does, so the
// person's choice is kept and nothing starts twice.
//
// No Electron import but its types, so unit tests can load it.
import type { App } from 'electron';

import { brand } from 'offlane-core/shared/brand';
import type { OpenAtLogin } from 'offlane-core/shared/launcher/types';

import type { CoreMode } from './ipc/adapter';

type LoginApp = Pick<
  App,
  'isPackaged' | 'getLoginItemSettings' | 'setLoginItemSettings'
>;

/** What starts at login: the core's launch agent, or the app itself. */
export type LoginKind = 'core' | 'app';

/** The core's launch agent's plist, as the bundle holds it and macOS names
 *  it. Its label, without `.plist`, is the one the core looks for to know
 *  launchd started it. */
export const CORE_AGENT_PLIST = `${brand.appBundleId}.core.plist`;

/** What the core's agent opens the app with at login, as any other start
 *  that wants no window: the launcher made ready, nothing else shown. */
export const BACKGROUND_ARG = '--background';

/** Whether this start of the app wants no window, only the launcher made
 *  ready: opened with --background, as the core's agent opens it at login,
 *  or opened at login by the app's own login item. */
export const startsInBackground = (
  argv: readonly string[],
  openedAtLogin: boolean,
): boolean => openedAtLogin || argv.includes(BACKGROUND_ARG);

/** System Settings › General › Login Items, where macOS asks the person to
 *  approve what starts at login. */
export const LOGIN_ITEMS_SETTINGS =
  'x-apple.systempreferences:com.apple.LoginItems-Settings.extension';

/** What starts at login for a way of reaching the core. */
export const loginKindOf = (mode: CoreMode): LoginKind =>
  mode === 'socket' ? 'core' : 'app';

/** What Electron is told, to ask macOS about one of the two. */
const serviceOf = (kind: LoginKind) =>
  kind === 'core'
    ? { type: 'agentService' as const, serviceName: CORE_AGENT_PLIST }
    : { type: 'mainAppService' as const };

/** When this run last turned the core's agent on, or null. */
let agentTurnedOnAt: number | null = null;

/** When this run last had launchd start a core: turning the core's agent on
 *  starts one at once, beside the one that runs. Null if it never has. */
export const launchdStartedCoreAt = (): number | null => agentTurnedOnAt;

/** Asks macOS to turn one of the two on or off. */
function ask(app: LoginApp, kind: LoginKind, on: boolean): void {
  if (on && kind === 'core') agentTurnedOnAt = Date.now();
  app.setLoginItemSettings({ openAtLogin: on, ...serviceOf(kind) });
}

/** How one of the two stands now, whether or not this build uses it. */
function standing(app: LoginApp, kind: LoginKind): OpenAtLogin {
  const { status } = app.getLoginItemSettings(serviceOf(kind));
  if (status === 'enabled') return 'on';
  return status === 'requires-approval' ? 'needs-approval' : 'off';
}

/** Turns one of the two on or off. Electron says nothing when macOS
 *  refuses, so how it then stands is looked at. */
function turn(app: LoginApp, kind: LoginKind, on: boolean): void {
  ask(app, kind, on);
  const now = standing(app, kind);
  if (on && now === 'off') throw new Error('macOS didn’t add Offlane');
  if (!on && now === 'on') throw new Error('macOS didn’t remove Offlane');
}

/** How it stands now. Null in development, where it would be Electron
 *  itself that started. */
export function openAtLogin(
  app: LoginApp,
  kind: LoginKind,
): OpenAtLogin | null {
  return app.isPackaged ? standing(app, kind) : null;
}

/** Turns it on or off. Turning the core's agent off leaves a core that is
 *  running now running: it only won't start at the next login. */
export function setOpenAtLogin(
  app: LoginApp,
  kind: LoginKind,
  on: boolean,
): void {
  if (!app.isPackaged) {
    throw new Error('Only the installed app can start at login');
  }
  turn(app, kind, on);
}

/** Whether macOS opened the app itself at login because it was asked to;
 *  not because it was open when the person logged out. A start by the
 *  core's agent comes with --background instead. */
export function appOpenedAtLogin(app: LoginApp): boolean {
  return (
    app.isPackaged &&
    app.getLoginItemSettings(serviceOf('app')).wasOpenedAtLogin &&
    standing(app, 'app') === 'on'
  );
}

/** A move from one of the two to the other. */
export type LoginMove = { from: LoginKind; to: LoginKind };

/**
 * Whether what starts at login must move, for a run that uses `kind`: when
 * the other one was asked for (on, or waiting for the person's approval),
 * it moves to `kind`. Nothing moves when the other is off.
 */
export function loginMoveOf(
  kind: LoginKind,
  states: Readonly<Record<LoginKind, OpenAtLogin>>,
): LoginMove | null {
  const other: LoginKind = kind === 'core' ? 'app' : 'core';
  return states[other] === 'off' ? null : { from: other, to: kind };
}

/**
 * Moves what starts at login to the one this run uses, if the other was
 * asked for: the app's own login item, from before the core had its own
 * process, becomes the core's agent, once, as after that the app's is off.
 * The new one is turned on first, and the old one off only if macOS took
 * the new one, so the person's choice is never lost on the way. Nothing in
 * development. The move made, or null.
 */
export function settleLoginItem(
  app: LoginApp,
  kind: LoginKind,
): LoginMove | null {
  if (!app.isPackaged) return null;
  const move = loginMoveOf(kind, {
    core: standing(app, 'core'),
    app: standing(app, 'app'),
  });
  if (!move) return null;
  turn(app, move.to, true);
  turn(app, move.from, false);
  return move;
}

/** The core's agent's label, as launchd knows it: its plist's name without
 *  `.plist`. */
export const CORE_AGENT_LABEL = CORE_AGENT_PLIST.replace(/\.plist$/, '');

/** The agent, as `launchctl` names it in the person's own session. */
export const agentTarget = (uid: number): string =>
  `gui/${uid}/${CORE_AGENT_LABEL}`;

/** Where `launchctl` is on every Mac. */
export const LAUNCHCTL = '/bin/launchctl';

/** Runs a program, never through a shell: its exit code, or null when it
 *  was stopped. Rejects only when it couldn't be run at all. */
export type RunExit = (
  file: string,
  args: string[],
) => Promise<{ code: number | null }>;

/**
 * Whether launchd has the core's agent loaded in the person's session:
 * `launchctl print` finds it. Null when that can't be told (launchctl
 * couldn't be run, or was stopped), so nothing is done on a guess.
 */
export async function agentLoaded(
  uid: number,
  run: RunExit,
): Promise<boolean | null> {
  try {
    const { code } = await run(LAUNCHCTL, ['print', agentTarget(uid)]);
    return code === null ? null : code === 0;
  } catch {
    return null;
  }
}

/** What looking at the core's agent as the app starts came to. */
export type AgentCheck =
  /** Start at Login is off (or waits for approval), or this is no
   *  installed app: nothing to look at. */
  | 'off'
  /** Loaded, or whether it is couldn't be told: nothing done. */
  | 'loaded'
  | 'unknown'
  /** Missing, and registered again: loaded now, or still not. */
  | 'registered'
  | 'still-missing';

/**
 * Registers the core's agent again when Start at Login is on, as macOS says,
 * but launchd hasn't the agent loaded. Replacing Offlane's bundle (an update)
 * can leave the agent unloaded until the next login, or for good, while
 * macOS still counts it as on; registering it again loads it, and does no
 * harm when it was loaded. Looked at on each start of an installed app.
 */
export async function reloadCoreAgent(
  app: LoginApp,
  loaded: () => Promise<boolean | null>,
): Promise<AgentCheck> {
  if (!app.isPackaged || standing(app, 'core') !== 'on') return 'off';
  const before = await loaded();
  if (before === null) return 'unknown';
  if (before) return 'loaded';
  ask(app, 'core', true);
  return (await loaded()) ? 'registered' : 'still-missing';
}
