// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's screen joined to the core in its own process, over the
// app's connection to it. The screen says it is the launcher's screen
// (`launcher.attach`), follows the launcher's topics, and does what the core
// asks of it on `launcher:screen`, answering each request by its method:
// the same face the service in this process would call, reached by
// messages. What only the screen knows (whether it may paste, whether
// Offlane opens at login, whether the menu bar icon shows) it tells the
// core as it changes, since the core can't ask it and wait. While the
// native launcher is in use, the screen stands down: it tells the core it is
// no longer a screen, lets go of what it held and does nothing the core asks
// until it steps back in.
// No Electron import: the client and the face are passed in, so unit tests
// drive this with fakes, and with the released core on a real socket.
import type { CoreClient, CoreEvent } from 'offlane-core/client';
import type {
  LauncherChoice,
  LauncherMenuState,
  LauncherScreenContext,
} from 'offlane-core/shared/core/launcherApi';
import type { Topic } from 'offlane-core/shared/core/topics';
import type { TrayAction } from 'offlane-core/shared/launcher/edgeTray';
import type { Effect } from 'offlane-core/shared/launcher/effects';
import {
  isInterfaceSize,
  isReturnAfter,
  isShowOn,
} from 'offlane-core/shared/launcher/panel';
import type { PillView } from 'offlane-core/shared/launcher/pill';
import type { GaugeLine } from 'offlane-core/shared/system/gauges';
import type { CarryOut, LauncherFace } from 'offlane-core/dist/core.js';
import {
  EDGE_TRAY_EMPTY,
  EDGE_TRAY_METHODS,
  EDGE_TRAY_TOPIC,
  edgeTrayStateOf,
  trayNoteOf,
} from '../../../shared/launcher/edgeTray';
import { gaugeLinesOf, gaugeMenuOf } from '../../../shared/launcher/gauges';
import { PREPARING_IPC } from '../../../shared/launcher/preparing';
import { READING_LINKS, readingLineOf } from '../../../shared/launcher/reading';
import {
  OVERLAY_REQUESTS,
  overlayIdOf,
  overlayOf,
} from '../../../shared/launcher/overlay';
import {
  WORK_SESSION_LINKS,
  workSessionLineOf,
} from '../../../shared/launcher/workSessions';
import type { TrayState } from './trayMenu';
import { projectMenuLineOf } from '../../../shared/projects';
import {
  type EdgeTrayScreen,
  GAUGES_TOPIC,
  type LauncherLink,
  type OverlayScreen,
  type ScreenLook,
  SETTINGS_TOPIC,
  STOP_AWAKE_LINK,
  UNMUTE_MICS_LINK,
} from './link';

/** The connection the screen talks on: the app's own to the core. */
export type ScreenClient = Pick<
  CoreClient,
  'call' | 'on' | 'subscribe' | 'state'
>;

/** The topics the app's main takes for itself; every other launcher topic
 *  is the panel's page's, sent on to it as it is. */
export const SCREEN_TOPICS = {
  settings: SETTINGS_TOPIC,
  menu: 'launcher:menu',
  screen: 'launcher:screen',
  detached: 'launcher:detached',
  gauges: GAUGES_TOPIC,
  edgeTray: EDGE_TRAY_TOPIC,
} as const;

/** The most of a selection the core takes; more is cut, not refused. */
export const MAX_SELECTION = 200_000;

/** Lets what the core asked as the screen joined be carried out: its
 *  requests come before its answer, and are taken up a moment after. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The longest request id and hotkey taken from the core. */
const MAX_ID = 64;
const MAX_ACCELERATOR = 100;

/** The dialogs there are, by what the core may ask the person to choose. */
const CHOICES: Readonly<Record<LauncherChoice, true>> = {
  files: true,
  'file-or-folder': true,
  'snippets-file': true,
  'quicklinks-file': true,
  'backup-file': true,
  'scripts-folder': true,
  'index-folder': true,
  app: true,
};

/** Until the core says otherwise: no menu bar icon, at the pointer, drawn
 *  as it always was. */
const PLAIN_LOOK: ScreenLook = {
  showInMenuBar: false,
  showOn: 'cursor',
  returnAfter: 0,
  interfaceSize: 'default',
  slimStart: false,
};

/** A menu with nothing in it, for when the core can't be asked. */
const EMPTY_MENU: TrayState = {
  hotkey: null,
  downloads: [],
  timers: [],
  clipboard: 'off',
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID;

const isAccelerator = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_ACCELERATOR;

/** The settings the screen draws itself by, if `data` holds them. */
export function lookOf(data: unknown): ScreenLook | null {
  if (!isRecord(data)) return null;
  const { showInMenuBar, showOn, returnAfter, interfaceSize, slimStart } = data;
  if (typeof showInMenuBar !== 'boolean') return null;
  if (!isShowOn(showOn)) return null;
  // A core from before the panel had these says nothing of them: it is
  // drawn as it always was.
  return {
    showInMenuBar,
    showOn,
    returnAfter: isReturnAfter(returnAfter)
      ? returnAfter
      : PLAIN_LOOK.returnAfter,
    interfaceSize: isInterfaceSize(interfaceSize)
      ? interfaceSize
      : PLAIN_LOOK.interfaceSize,
    slimStart: slimStart === true,
  };
}

/** The menu bar's menu, if `data` is one the tray can draw. */
export function menuOf(data: unknown): LauncherMenuState | null {
  if (!isRecord(data)) return null;
  const { hotkey, downloads, timers, clipboard, nextTimer } = data;
  if (hotkey !== null && typeof hotkey !== 'string') return null;
  if (!Array.isArray(downloads) || !downloads.every(isRecord)) return null;
  if (!Array.isArray(timers) || !timers.every(isRecord)) return null;
  if (clipboard !== 'off' && clipboard !== 'on' && clipboard !== 'paused')
    return null;
  if (data.runs !== undefined && !Array.isArray(data.runs)) return null;
  if (data.awake !== undefined && typeof data.awake !== 'string') return null;
  // Only ever said as true, while the microphones are muted.
  if (data.micsMuted !== undefined && data.micsMuted !== true) return null;
  const next =
    typeof nextTimer === 'number' && Number.isFinite(nextTimer)
      ? nextTimer
      : null;
  // An older core still says its outputs: the menu no longer lists them.
  const {
    background: _given,
    outputs: _outputs,
    awake: _awake,
    workSession: _workSession,
    reading: _reading,
    project: _project,
    ...rest
  } = data;
  const background = menuBackgroundOf(data.background);
  // A work session the menu bar can't draw is left out, not the menu.
  const workSession = workSessionLineOf(data.workSession);
  // So is what is read aloud.
  const reading = readingLineOf(data.reading);
  // And so is an open project.
  const project = projectMenuLineOf(data.project);
  return {
    ...(rest as unknown as LauncherMenuState),
    // How the Mac is kept awake, cut as every line the core says is.
    ...(data.awake && { awake: data.awake.slice(0, MAX_LINE) }),
    ...(workSession && { workSession }),
    ...(reading && { reading }),
    ...(project && { project }),
    ...(background && { background }),
    nextTimer: next,
  };
}

/** The longest line of the menu's background part kept. */
const MAX_LINE = 200;
/** The most download lines kept. */
const MAX_LINES = 16;

/**
 * The menu's background part ("Background: 2 Jobs", downloads under way),
 * as the core said it: only strings, short ones, and not many; undefined
 * when it isn't one, so the menu shows none.
 */
export function menuBackgroundOf(
  raw: unknown,
): LauncherMenuState['background'] {
  if (!isRecord(raw)) return undefined;
  const { jobs, jobsLine, downloads } = raw;
  if (typeof jobs !== 'number' || !Number.isFinite(jobs)) return undefined;
  if (jobsLine !== null && typeof jobsLine !== 'string') return undefined;
  if (!Array.isArray(downloads)) return undefined;
  return {
    jobs,
    jobsLine: jobsLine === null ? null : jobsLine.slice(0, MAX_LINE),
    downloads: downloads
      .filter((line): line is string => typeof line === 'string')
      .slice(0, MAX_LINES)
      .map((line) => line.slice(0, MAX_LINE)),
  };
}

export interface ConnectedScreenDeps {
  client: ScreenClient;
  /** The launcher topics the core describes: those it can be told. */
  topics: readonly Topic[];
  /** Of those, the ones the panel's page listens on. */
  pageTopics: readonly Topic[];
  log?: (line: string) => void;
}

/**
 * The launcher's screen's way to the core over its socket. Joined once the
 * screen is made; joined again each time the client reaches the core
 * afresh, as the core forgets a screen whose connection went.
 */
export function connectedScreen(deps: ConnectedScreenDeps): LauncherLink {
  const { client, log = () => {} } = deps;
  const forwarded = new Set<string>(deps.pageTopics);
  let face: LauncherFace | null = null;
  let carryOut: CarryOut | null = null;
  let look: ScreenLook = PLAIN_LOOK;
  let menu: LauncherMenuState | null = null;
  /** Item hotkeys the core asked for and macOS gave, held for it. */
  const items = new Set<string>();
  /** What was told of the screen on this connection, so only changes go. */
  let told: LauncherScreenContext = {};
  /** Another connection became the screen: this one stops being it. */
  let detached = false;
  /** The app stood its screen down for the native launcher: nothing the
   *  core asks is done, and it isn't joined again, until it steps back in. */
  let left = false;
  /** Each joining, so what an older one started is left alone. */
  let joining = 0;
  /** Where the overlays the core asks for show, once the screen has them. */
  let overlays: OverlayScreen | null = null;
  /** Where the Top-Edge Tray shows, once the screen has it. */
  let edgeTray: EdgeTrayScreen | null = null;
  /** The launcher is on, on this screen, and so is the tray: the core has
   *  no setting of its own for it. */
  let trayOn = false;
  /** The menu bar's gauges as the core last said them, and who draws them. */
  let gauges: GaugeLine[] = [];
  let gaugesChanged = () => {};
  const setGauges = (lines: GaugeLine[]) => {
    gauges = lines;
    gaugesChanged();
  };

  const failed = (what: string) => (error: unknown) =>
    log(
      `[launcher] ${what}: ${error instanceof Error ? error.message : String(error)}`,
    );

  /** A method of the screen's, its answer not needed. */
  const send = (method: string, params?: unknown): void => {
    if (client.state !== 'connected') return;
    client.call(method, params).catch(failed(`${method} failed`));
  };

  /** Tells the core what changed of what only the screen knows. */
  const report = (context: LauncherScreenContext): void => {
    const changed: LauncherScreenContext = {};
    for (const [name, value] of Object.entries(context) as [
      keyof LauncherScreenContext,
      unknown,
    ][]) {
      if (name !== 'selection' && name !== 'firstPaint' && told[name] === value)
        continue;
      (changed as Record<string, unknown>)[name] = value;
    }
    if (Object.keys(changed).length === 0) return;
    told = { ...told, ...changed };
    send('launcher.context', changed);
  };

  /** What the screen knows of itself now. */
  const ownContext = (now: LauncherFace): LauncherScreenContext => ({
    canPaste: now.canPaste(),
    pasteReady: now.pasteReady(),
    trusted: now.trusted(false),
    openAtLogin: now.openAtLogin(),
  });

  /** Lets go of the item hotkeys held for the core, which has forgotten
   *  them (its screen's connection went) or no longer wants them. Its
   *  overlays go with them: it can no longer tell any of them to. */
  const releaseItems = () => {
    for (const accelerator of items) face?.unregisterHotkey(accelerator);
    items.clear();
    overlays?.hideAll();
    // The tray closes and stops watching: the launcher is off or another
    // screen's, or nothing would say what the tray holds.
    trayOn = false;
    edgeTray?.off();
    // Its gauges go too: nothing would keep them up to date.
    if (gauges.length > 0) setGauges([]);
  };

  /** Asks the core what the tray holds, each file looked for first, and
   *  draws it. */
  const askForTray = () => {
    if (!trayOn) return;
    const mine = joining;
    client
      .call(EDGE_TRAY_METHODS.state)
      .then((answer) => {
        const given = edgeTrayStateOf(answer);
        if (given && trayOn && mine === joining) edgeTray?.setState(given);
      })
      .catch(failed('The tray couldn’t be asked for'));
  };

  /** Turns the tray on with the launcher, empty until the core has said what
   *  it holds; each change after comes on its topic. A core from before the
   *  tray has none. */
  const turnTrayOn = () => {
    const known: readonly string[] = deps.topics;
    if (!known.includes(SCREEN_TOPICS.edgeTray)) return;
    trayOn = true;
    edgeTray?.setState(EDGE_TRAY_EMPTY);
    askForTray();
  };

  /** Asks the core to do something with the tray's rows: what the screen is
   *  then to do; nothing while it isn't the launcher's screen. Rejects as
   *  the core does. */
  const askTray = async (
    action: TrayAction,
    ids: string[],
    recipe?: string,
  ): Promise<Effect[]> => {
    if (client.state !== 'connected' || detached || left) return [];
    const answer = await client.call<unknown>(EDGE_TRAY_METHODS.act, {
      action,
      ids,
      ...(recipe !== undefined && { recipe }),
    });
    return isRecord(answer) && Array.isArray(answer.effects)
      ? (answer.effects as Effect[])
      : [];
  };

  /** Does something with the tray's rows, and carries out what the core
   *  answers. */
  const actOnTray = (
    action: TrayAction,
    ids: string[],
    recipe?: string,
  ): void => {
    askTray(action, ids, recipe)
      .then(async (effects) => {
        if (effects.length > 0) await carryOut?.(effects);
      })
      .catch(failed(`The tray’s files: ${action} failed`));
  };

  /** Redraws the menu bar icon as the core now wants it, and tells the
   *  core whether it shows. */
  const syncMenuBar = (now: LauncherFace) => {
    now.syncMenuBar();
    report({ menuBar: now.menuBarShown() });
  };

  /** Carries out one thing the core asked, and answers it if it waits. */
  const carry = async (
    now: LauncherFace,
    act: CarryOut,
    asked: Record<string, unknown>,
  ): Promise<void> => {
    switch (asked.request) {
      case 'turnOn':
        now.turnOn();
        turnTrayOn();
        return;
      case 'turnOff':
        releaseItems();
        now.turnOff();
        return;
      case 'holdHotkey': {
        const { id, accelerator } = asked;
        if (!isId(id) || !isAccelerator(accelerator)) break;
        let ok = false;
        try {
          ok = await now.holdHotkey(accelerator);
        } catch (error) {
          failed(`The hotkey ${accelerator} couldn’t be taken`)(error);
        }
        send('launcher.hotkeyResult', { id, ok });
        return;
      }
      case 'registerHotkey': {
        const { id, accelerator } = asked;
        if (!isId(id) || !isAccelerator(accelerator)) break;
        let ok = false;
        try {
          ok = now.registerHotkey(accelerator, () =>
            send('launcher.hotkeyPressed', { accelerator }),
          ).ok;
        } catch (error) {
          failed(`The hotkey ${accelerator} couldn’t be taken`)(error);
        }
        if (ok) items.add(accelerator);
        send('launcher.hotkeyResult', { id, ok });
        return;
      }
      case 'unregisterHotkey': {
        const { accelerator } = asked;
        if (!isAccelerator(accelerator) || !items.has(accelerator)) return;
        items.delete(accelerator);
        now.unregisterHotkey(accelerator);
        return;
      }
      case 'choose': {
        const { id, choice } = asked;
        if (
          !isId(id) ||
          typeof choice !== 'string' ||
          !Object.hasOwn(CHOICES, choice)
        )
          break;
        const paths = await now
          .choose(choice as LauncherChoice)
          .catch((error: unknown) => {
            failed('The dialog couldn’t be shown')(error);
            return [] as string[];
          });
        if (paths.length === 0) {
          send('launcher.chosen', { id, cancelled: true });
        } else if (choice === 'app') {
          send('launcher.chosen', { id, app: paths[0] });
        } else {
          send('launcher.chosen', { id, paths });
        }
        return;
      }
      case 'selection': {
        const { id } = asked;
        if (!isId(id)) break;
        const text = await now.selectedText().catch((error: unknown) => {
          failed('The selection couldn’t be read')(error);
          return null;
        });
        report({
          selection: {
            id,
            text: text === null ? null : text.slice(0, MAX_SELECTION),
          },
        });
        return;
      }
      case 'askAccessibility':
        report({ trusted: now.trusted(true) });
        return;
      case 'openAtLogin': {
        if (typeof asked.on !== 'boolean') break;
        try {
          now.setOpenAtLogin(asked.on);
        } catch (error) {
          failed('Open at Login couldn’t be changed')(error);
        }
        report({ openAtLogin: now.openAtLogin() });
        return;
      }
      case 'followRun':
        if (isId(asked.runId)) now.followRun(asked.runId);
        return;
      case 'runsChanged':
        now.runsChanged();
        return;
      case OVERLAY_REQUESTS.show: {
        // One that isn't an overlay the screen can draw isn't shown at all.
        const view = overlayOf(asked.view);
        if (!view) break;
        overlays?.show(view);
        return;
      }
      case OVERLAY_REQUESTS.hide: {
        const id = overlayIdOf(asked.id);
        if (id === null) break;
        overlays?.hide(id);
        return;
      }
      case 'effects': {
        const { id, effects } = asked;
        if (!isId(id) || !Array.isArray(effects)) break;
        const ok = await act(effects as Effect[]).catch((error: unknown) => {
          failed('What the launcher decided couldn’t be done')(error);
          return false;
        });
        send('launcher.carriedOut', { id, ok });
        return;
      }
    }
    log(
      `[launcher] The core asked something not understood: ${String(asked.request).slice(0, 40)}`,
    );
  };

  const onEvent = ({ topic, data }: CoreEvent): void => {
    const now = face;
    const act = carryOut;
    if (!now || !act || detached || left) return;
    if (forwarded.has(topic)) {
      now.publish(topic, data);
      return;
    }
    switch (topic) {
      case SCREEN_TOPICS.settings: {
        // The page searches again for "Preparing Offlane…", told only that
        // they changed: the settings name the person's folders.
        now.publish(PREPARING_IPC.changed, null);
        const given = lookOf(data);
        if (!given) return;
        look = given;
        syncMenuBar(now);
        return;
      }
      case SCREEN_TOPICS.menu: {
        const given = menuOf(data);
        if (!given) return;
        menu = given;
        syncMenuBar(now);
        return;
      }
      case SCREEN_TOPICS.gauges: {
        const given = gaugeLinesOf(data);
        if (given) setGauges(given);
        return;
      }
      case SCREEN_TOPICS.edgeTray: {
        // Files can be put in the tray while the launcher is off, by a
        // capture's card, say: it stays closed all the same.
        const given = trayOn ? edgeTrayStateOf(data) : null;
        if (given) edgeTray?.setState(given);
        return;
      }
      case SCREEN_TOPICS.screen:
        if (isRecord(data)) {
          carry(now, act, data).catch(failed('A request of the core’s failed'));
        }
        return;
      case SCREEN_TOPICS.detached:
        // Another of Offlane's screens has the launcher now: this one lets
        // go of its panel and hotkeys, and doesn't take it back.
        detached = true;
        releaseItems();
        now.turnOff();
        return;
    }
  };

  /** Says to the core, on the connection there is now, that this is the
   *  launcher's screen, and tells it what the screen knows. */
  const attach = async (now: LauncherFace): Promise<void> => {
    joining += 1;
    const mine = joining;
    told = {};
    await client.subscribe(deps.topics);
    await client.call('launcher.attach');
    if (mine !== joining || detached || left) return;
    report({
      ...ownContext(now),
      visible: now.visible(),
      menuBar: now.menuBarShown(),
    });
    // Work the core holds back until the main window has drawn.
    now.afterFirstPaint(() => {
      if (mine === joining) report({ firstPaint: true });
    });
    // The gauges as they are now; each change after comes on their topic.
    // A core from before them has none to draw.
    if (deps.topics.includes(SCREEN_TOPICS.gauges)) {
      const lines = await client
        .call('launcher.gauges')
        .then(gaugeLinesOf, (error: unknown) => {
          failed('The gauges couldn’t be asked for')(error);
          return null;
        });
      if (lines && mine === joining && !detached && !left) setGauges(lines);
    }
  };

  return {
    join(given, act) {
      if (face) throw new Error('The launcher’s screen has joined already.');
      face = given;
      carryOut = act;
      client.on('event', onEvent);
      client.on('state', (state) => {
        if (state !== 'connected') {
          // The core forgets the screen with its connection, the hotkeys
          // it was given with it; pressing one now would reach nothing.
          joining += 1;
          releaseItems();
          return;
        }
        if (detached || left) return;
        attach(given).catch(
          failed('The launcher couldn’t join the core again'),
        );
      });
      if (client.state !== 'connected') return Promise.resolve();
      return attach(given)
        .then(settle)
        .catch(failed('The launcher couldn’t join the core'));
    },
    leave() {
      const already = left;
      left = true;
      // An attach under way finds it has been overtaken, and says nothing.
      joining += 1;
      releaseItems();
      // The core is told this connection is no longer a screen, so its calls
      // go to the screen of the moment (the native launcher) and nothing
      // waits on this one. Best effort: a failure is logged, and the core
      // forgets the screen with its connection anyway.
      if (!already) send('launcher.detach');
    },
    rejoin() {
      const now = face;
      if (!now) return Promise.resolve();
      left = false;
      // Taking it back from the native launcher is the point: the core tells
      // that one it has been replaced.
      detached = false;
      if (client.state !== 'connected') return Promise.resolve();
      return attach(now)
        .then(settle)
        .catch(failed('The launcher couldn’t join the core'));
    },
    look: () => look,
    shown() {
      // Whether it may paste is read as the panel shows, so the core
      // decides by how things are now.
      if (face) report(ownContext(face));
      if (client.state !== 'connected') return false;
      // The core says whether the panel's place was kept. Not answered,
      // it is taken as lost: the page clears itself, as it always did.
      return client
        .call<{ kept?: unknown } | undefined>('launcher.shown')
        .then((answer) => answer?.kept === true)
        .catch((error) => {
          failed('launcher.shown failed')(error);
          return false;
        });
    },
    hidden: () => send('launcher.hidden'),
    holdHistory: (on) => send('launcher.holdHistory', { on }),
    pillOf: async (runId): Promise<PillView | null> => {
      try {
        return await client.call<PillView | null>('launcher.pillOf', {
          runId,
        });
      } catch (error) {
        failed('The run couldn’t be followed')(error);
        return null;
      }
    },
    nextTimer: () => menu?.nextTimer ?? null,
    menu: async (hotkey): Promise<TrayState> => {
      try {
        const fresh = menuOf({
          ...(await client.call<Record<string, unknown>>('launcher.menu', {
            hotkey,
          })),
          nextTimer: menu?.nextTimer ?? null,
        });
        if (fresh) {
          menu = fresh;
          return fresh;
        }
      } catch (error) {
        failed('The menu couldn’t be asked for')(error);
      }
      return menu ?? EMPTY_MENU;
    },
    cancelTimer: (id) => send('launcher.cancelTimer', { id }),
    pauseClipboard: () => send('launcher.pauseClipboard'),
    resumeClipboard: () => send('launcher.resumeClipboard'),
    stopAwake: () => send('launcher.deepLink', { url: STOP_AWAKE_LINK }),
    micsMuted: () => menu?.micsMuted === true,
    unmuteMics: () => send('launcher.deepLink', { url: UNMUTE_MICS_LINK }),
    workSession: () => menu?.workSession ?? null,
    project: () => menu?.project ?? null,
    runWorkSession: (command) =>
      send('launcher.deepLink', { url: WORK_SESSION_LINKS[command] }),
    endWorkSession: async (sure) => {
      if (client.state !== 'connected') return;
      const end = () =>
        client.call('launcher.deepLink', { url: WORK_SESSION_LINKS.end });
      try {
        await end();
        if (!sure) return;
        // Asked afresh rather than from the menu last told, which may not
        // have arrived yet: a session that ended meanwhile isn't ended
        // twice.
        const now = await client.call<Record<string, unknown>>(
          'launcher.menu',
          { hotkey: null },
        );
        if (workSessionLineOf(now?.workSession)) await end();
      } catch (error) {
        failed('The work session couldn’t be ended')(error);
      }
    },
    reading: () => menu?.reading ?? null,
    runReading: (command) =>
      send('launcher.deepLink', { url: READING_LINKS[command] }),
    gauges: () => gauges,
    followGauges: (listener) => {
      gaugesChanged = listener;
    },
    gaugeMenu: async (id) => {
      if (client.state !== 'connected' || detached || left) return null;
      try {
        return gaugeMenuOf(await client.call('launcher.gaugeMenu', { id }), id);
      } catch (error) {
        failed('The gauge’s menu couldn’t be asked for')(error);
        return null;
      }
    },
    testConnection: () => send('launcher.testConnection'),
    openPage: (route) => client.call('launcher.openPage', { route }),
    windowActions: (given) => client.call('launcher.windowActions', { given }),
    launcherPaths: (request) => client.call('launcher.launcherPaths', request),
    holdFiles: (paths, via) =>
      client.call('launcher.holdFiles', { paths, add: false, via }),
    // Asked even while stood down: the core sends the show to the screen of
    // the moment, which is then the native launcher, not this one. Only an
    // answer that says so counts as shown.
    showHolding: async (paths) => {
      const answer = await client.call('launcher.holdFiles', {
        paths,
        add: false,
        via: 'dock',
        show: true,
      });
      return (
        typeof answer === 'object' &&
        answer !== null &&
        'shown' in answer &&
        answer.shown === true
      );
    },
    say: (note) => send('launcher.say', { note }),
    overlays(screen) {
      if (overlays) throw new Error('The overlays have a screen already.');
      overlays = screen;
    },
    overlayPressed: (id, itemId) =>
      send(OVERLAY_REQUESTS.pressed, { id, itemId }),
    overlayInput: (id, input) => send(OVERLAY_REQUESTS.input, { id, input }),
    edgeTray(screen) {
      if (edgeTray) throw new Error('The tray has a screen already.');
      edgeTray = screen;
    },
    edgeTrayRefresh: askForTray,
    edgeTrayAdd: async (paths) => {
      if (client.state !== 'connected' || detached || left) return null;
      try {
        return trayNoteOf(await client.call(EDGE_TRAY_METHODS.add, { paths }));
      } catch (error) {
        failed('The files couldn’t be put in the tray')(error);
        return null;
      }
    },
    edgeTrayRemove: (ids) => send(EDGE_TRAY_METHODS.remove, { ids }),
    edgeTrayClear: () => send(EDGE_TRAY_METHODS.clear),
    edgeTrayAct: (action, ids) => actOnTray(action, ids),
    edgeTrayFiles: async (action, ids) => {
      try {
        const effects = await askTray(action, ids);
        return effects.flatMap((effect) =>
          effect.kind === 'dragOut' || effect.kind === 'airDrop'
            ? effect.files
            : [],
        );
      } catch (error) {
        failed('The tray’s files couldn’t be handed over')(error);
        return [];
      }
    },
    edgeTrayRecipes: async () => {
      if (client.state !== 'connected' || detached || left) return [];
      const answer = await client.call<unknown>('recipes.list');
      return isRecord(answer) && Array.isArray(answer.recipes)
        ? answer.recipes
        : [];
    },
    // Answered with the form of what the recipe asks at each run, or the
    // launcher with its card.
    edgeTrayRecipe: (ids, recipeId) => actOnTray('recipe', ids, recipeId),
    refresh() {
      if (face && !detached && !left) report(ownContext(face));
    },
  };
}
