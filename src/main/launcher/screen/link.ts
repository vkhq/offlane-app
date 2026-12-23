// SPDX-License-Identifier: GPL-3.0-or-later
// What the launcher's screen asks of the launcher's service, whichever way
// it reaches it: the service's own object, while the core runs in the
// app's process, or the core's methods over its socket (see connected.ts).
// The screen is written against this alone, so the two ways can't drift.
// No Electron import, so unit tests can load it.
import type {
  CarryOut,
  CoreLauncher,
  LauncherFace,
} from 'offlane-core/dist/core.js';
import type { TrayState } from './trayMenu';
import type { Acted } from 'offlane-core/shared/launcher/effects';
import { deepLinkFor } from 'offlane-core/shared/launcher/deepLink';
import type { PillView } from 'offlane-core/shared/launcher/pill';
import type {
  GaugeId,
  GaugeLine,
  GaugeMenu,
} from 'offlane-core/shared/system/gauges';
import type { LauncherSettings } from 'offlane-core/shared/launcher/types';
import type { WindowActions } from 'offlane-core/shared/launcher/window';
import type { WorkSessionLine } from 'offlane-core/shared/launcher/workSessions';
import type { ProjectMenuLine } from 'offlane-core/shared/projects/launcher';
import type { ReadingLine } from 'offlane-core/shared/launcher/readAloud';
import type { GridInput } from 'offlane-core/shared/windows/grid';

import { gaugeLinesOf, gaugeMenuOf } from '../../../shared/launcher/gauges';
import type {
  EdgeTrayState,
  TrayAction,
} from 'offlane-core/shared/launcher/edgeTray';
import type { OverlayView } from '../../../shared/launcher/overlay';
import { PREPARING_IPC } from '../../../shared/launcher/preparing';
import {
  READING_LINKS,
  type ReadingCommand,
} from '../../../shared/launcher/reading';
import {
  WORK_SESSION_LINKS,
  type WorkSessionCommand,
} from '../../../shared/launcher/workSessions';

/** What the screen needs to know of the launcher's settings to draw it:
 *  its menu bar icon, and the panel's display, size and height, and
 *  whether a hidden panel keeps its place. */
export type ScreenLook = Pick<
  LauncherSettings,
  'showInMenuBar' | 'showOn' | 'returnAfter' | 'interfaceSize' | 'slimStart'
>;

/** The link that runs Stop Staying Awake, which the menu bar's menu
 *  offers while the Mac is kept awake: run as any link to an item is. */
export const STOP_AWAKE_LINK = deepLinkFor('command:system-stay-awake-stop');

/** The link that runs Unmute All Microphones, which the menu bar's menu
 *  offers while they are muted. */
export const UNMUTE_MICS_LINK = deepLinkFor('command:unmute-microphones');
/** What the core tells its screen each time the menu bar's gauges change. */
export const GAUGES_TOPIC = 'launcher:gauges';
/** What the core tells its screen each time the launcher's settings
 *  change, the file index's progress among them. */
export const SETTINGS_TOPIC = 'launcher:settings';

/** The screen's overlays, as the service's requests reach them. */
export interface OverlayScreen {
  show(view: OverlayView): void;
  hide(id: string): void;
  /** Every one goes: the service that would tell each to go can't. */
  hideAll(): void;
}

/** What the tray's own window does with files, once told where they are. */
export type EdgeTrayHandOver = Extract<TrayAction, 'drag' | 'airdrop'>;

/** The screen's Top-Edge Tray, as the service's word reaches it. */
export interface EdgeTrayScreen {
  /** What the tray holds now. It is on from then until it is told `off`. */
  setState(state: EdgeTrayState): void;
  /** Off and closed: the launcher is off, or the service that says what the
   *  tray holds can't. */
  off(): void;
}

/** The screen's way to the launcher's service. */
export interface LauncherLink {
  /** Joins the screen to the service: what the service asks of its face,
   *  and how what it decides is carried out. Once. Settles once the
   *  service has had its first say (turned the panel on, say), or failed
   *  to; never rejects. */
  join(face: LauncherFace, carryOut: CarryOut): Promise<void>;
  /** Stops being the launcher's screen, while another launcher (the native
   *  one) is in use: the core is told so, the item hotkeys held for it are
   *  let go of, and nothing it asks is done until `rejoin`. The face's own
   *  panel and hotkey are the caller's to let go of. */
  leave(): void;
  /** Becomes the launcher's screen again after `leave`, taking it from any
   *  other. Settles as `join` does; never rejects. */
  rejoin(): Promise<void>;
  /** The settings the screen draws itself by, as they are now. */
  look(): ScreenLook;
  /** The panel is about to show. Whether it shows what it had as it hid
   *  (what was typed, and the view it was in), which the service decides
   *  by how long a hidden panel keeps its place; false where it can't be
   *  asked. Never rejects. */
  shown(): boolean | Promise<boolean>;
  /** The panel has hidden and its page cleared itself. */
  hidden(): void;
  /** Copies are left alone while `on`: Offlane itself is writing them. */
  holdHistory(on: boolean): void;
  /** A hotkey's run, as the pill shows it; null once it has gone. */
  pillOf(runId: string): PillView | null | Promise<PillView | null>;
  /** When the next timer ends, for the menu bar; null with none. */
  nextTimer(): number | null;
  /** The menu bar icon's menu, given the panel's hotkey. */
  menu(hotkey: string | null): TrayState | Promise<TrayState>;
  cancelTimer(id: string): void;
  pauseClipboard(): void;
  resumeClipboard(): void;
  /** Lets the Mac sleep again, from the menu bar. */
  stopAwake(): void;
  /** Whether every microphone is muted, as the core last said: the menu
   *  bar shows a sign meanwhile. */
  micsMuted(): boolean;
  /** Puts the microphones back as they were, from the menu bar. */
  unmuteMics(): void;
  /** The work session under way, as the core last said: the menu bar
   *  counts it down meanwhile. Null for none. */
  workSession(): WorkSessionLine | null;
  /** The open project, as the core last said: the menu bar shows it,
   *  with Close Project. Null for none. */
  project(): ProjectMenuLine | null;
  /** Runs one of the session's commands, from the menu bar. */
  runWorkSession(command: WorkSessionCommand): void;
  /** Ends the session, from the menu bar. With work left, the core asks
   *  to be asked again: `sure` once the person has said so here, and it
   *  is asked again while the session still runs. Never rejects. */
  endWorkSession(sure: boolean): Promise<void>;
  /** What Read Aloud reads, or has paused, as the core last said: the
   *  menu bar offers its commands meanwhile. Null while nothing is read. */
  reading(): ReadingLine | null;
  /** Pauses or resumes, stops, or changes the speed of what is read, from
   *  the menu bar. */
  runReading(command: ReadingCommand): void;
  /** The menu bar's gauges to draw now, in order; none while the launcher
   *  is off or stood down. */
  gauges(): GaugeLine[];
  /** Calls `listener` each time the gauges may have changed. Once. */
  followGauges(listener: () => void): void;
  /** A gauge's menu, as it is clicked; null where it couldn't be asked.
   *  Never rejects. */
  gaugeMenu(id: GaugeId): Promise<GaugeMenu | null>;
  /** Test Connection, from the network gauge's menu. */
  testConnection(): void;
  /** Opens a route of the main window's page, from the menu bar. */
  openPage(route: string): Promise<Acted<void>>;
  /** The rows offered for files given to the main window; untrusted. */
  windowActions(given: unknown): Promise<WindowActions>;
  /** The files ⌘⇧K in the main window hands the launcher; untrusted. */
  launcherPaths(request: unknown): Promise<string[]>;
  /** Holds files given from the Dock or the main window. */
  holdFiles(paths: string[], via: 'dock' | 'app'): Promise<unknown>;
  /** Asks the core to show the launcher's panel on whichever screen is the
   *  launcher's now, and to hold files given from the Dock in it; whether a
   *  screen showed it. Not shown, nothing is held. Used while the app has
   *  stood down for the native launcher, which the app doesn't talk to. */
  showHolding(paths: string[]): Promise<boolean>;
  /** A note for the panel, now or when it next shows. */
  say(note: string): void;
  /** Gives the overlays the service asks for somewhere to show. Once. */
  overlays(screen: OverlayScreen): void;
  /** An overlay was pressed: on a row of its list, or anywhere else. */
  overlayPressed(id: string, itemId: string | null): void;
  /** A key or a drag on a grid overlay, the drag's point on the screen. */
  overlayInput(id: string, input: GridInput): void;
  /** Gives the Top-Edge Tray the service speaks of somewhere to show.
   *  Once. */
  edgeTray(screen: EdgeTrayScreen): void;
  /** Has each of the tray's files looked for again, and the tray told what
   *  it then holds. */
  edgeTrayRefresh(): void;
  /** Files let go of on the tray, by their paths; what the service says of
   *  it (how many were added, that it is full, or that it held them all
   *  already); null if they couldn't be put there. */
  edgeTrayAdd(paths: string[]): Promise<string | null>;
  /** Rows taken out of the tray. */
  edgeTrayRemove(ids: string[]): void;
  /** Everything taken out of it. */
  edgeTrayClear(): void;
  /** Something done with rows, by their ids, and what the service decided
   *  then carried out. */
  edgeTrayAct(action: 'open' | 'reveal' | 'tool', ids: string[]): void;
  /** The files of rows to be dragged out of the tray's own window, or
   *  shared over it, looked for first; none where they can't be. */
  edgeTrayFiles(action: EdgeTrayHandOver, ids: string[]): Promise<string[]>;
  /** The person's recipes, as the core lists them, for the tray's menus;
   *  none where they can't be read. */
  edgeTrayRecipes(): Promise<unknown[]>;
  /** Rows run through a kept recipe, by its id, and what the service
   *  decided then carried out. */
  edgeTrayRecipe(ids: string[], recipeId: string): void;
  /** Offlane has come to the front: what only the screen knows (whether
   *  it may paste, whether it opens at login) may have changed meanwhile. */
  refresh(): void;
}

/**
 * The service in this process, called directly, as it always was. What it
 * tells the screen goes to the screen's face; `overhear`, if given, hears
 * each of those as well, for what main keeps of its own (the colour
 * schemes, which the core tells only its screen).
 */
export function localLink(
  core: CoreLauncher,
  overhear?: (topic: string, data: unknown) => void,
): LauncherLink {
  const { service } = core;
  let gaugesChanged = () => {};
  return {
    // Joined at once: the service has had its say when this returns. The
    // gauges are drawn by main, beside the menu bar icon, not by the
    // panel's page, so their changes are heard here.
    join: (face, carryOut) => {
      core.attach(
        {
          ...face,
          publish: (topic, data) => {
            if (topic === GAUGES_TOPIC) {
              gaugesChanged();
              return;
            }
            face.publish(topic, data);
            // The page searches again for "Preparing Offlane…", as it does
            // with the core in its own process.
            if (topic === SETTINGS_TOPIC) {
              face.publish(PREPARING_IPC.changed, null);
            }
            overhear?.(topic, data);
          },
        },
        carryOut,
      );
      return Promise.resolve();
    },
    // Another launcher can only reach a core in its own process, so this
    // screen is the only one there can be, and never stands down.
    leave: () => {
      throw new Error('The launcher in this process can’t stand down.');
    },
    rejoin: () => Promise.resolve(),
    look: () => service.settings.get(),
    shown: () => service.shown(),
    hidden: () => service.hidden(),
    holdHistory: (on) => service.holdHistory(on),
    pillOf: (runId) => service.pillOf(runId),
    nextTimer: () => service.nextTimer(),
    menu: (hotkey) => service.menu(hotkey),
    cancelTimer: (id) => service.cancelTimer(id),
    pauseClipboard: () => service.pauseClipboard(),
    resumeClipboard: () => service.resumeClipboard(),
    stopAwake: () => {
      service
        .deepLink(STOP_AWAKE_LINK)
        .catch((error: unknown) =>
          console.error('[launcher] Staying awake couldn’t be stopped:', error),
        );
    },
    micsMuted: () => service.menu(null).micsMuted === true,
    unmuteMics: () => {
      service
        .deepLink(UNMUTE_MICS_LINK)
        .catch((error: unknown) =>
          console.error(
            '[launcher] The microphones couldn’t be unmuted:',
            error,
          ),
        );
    },
    workSession: () => service.menu(null).workSession ?? null,
    project: () => service.menu(null).project ?? null,
    runWorkSession: (command) => {
      service
        .deepLink(WORK_SESSION_LINKS[command])
        .catch((error: unknown) =>
          console.error(
            '[launcher] The work session couldn’t be changed:',
            error,
          ),
        );
    },
    endWorkSession: async (sure) => {
      try {
        await service.deepLink(WORK_SESSION_LINKS.end);
        if (sure && service.menu(null).workSession) {
          await service.deepLink(WORK_SESSION_LINKS.end);
        }
      } catch (error) {
        console.error('[launcher] The work session couldn’t be ended:', error);
      }
    },
    reading: () => service.menu(null).reading ?? null,
    runReading: (command) => {
      service
        .deepLink(READING_LINKS[command])
        .catch((error: unknown) =>
          console.error('[launcher] Reading aloud couldn’t be changed:', error),
        );
    },
    gauges: () => gaugeLinesOf(service.gauges()) ?? [],
    followGauges: (listener) => {
      gaugesChanged = listener;
    },
    gaugeMenu: async (id) => {
      try {
        return gaugeMenuOf(await service.gaugeMenu(id), id);
      } catch (error) {
        console.error('[launcher] The gauge’s menu couldn’t be read:', error);
        return null;
      }
    },
    testConnection: () => service.testConnection(),
    openPage: (route) => service.openPage(route),
    windowActions: (given) => service.windowActions(given),
    launcherPaths: (request) => service.launcherPaths(request),
    holdFiles: (paths, via) => service.holdFiles(paths, false, via),
    // With the service in this process there is no other screen to show the
    // panel: the native launcher is reached only through the core's own.
    showHolding: () => Promise.resolve(false),
    say: (note) => service.say(note),
    // The service in this process asks for no overlays: they are asked for
    // over the core's connection alone.
    overlays: () => {},
    overlayPressed: () => {},
    overlayInput: () => {},
    // Nor the tray, whose files only the core's own process keeps.
    edgeTray: () => {},
    edgeTrayRefresh: () => {},
    edgeTrayAdd: () => Promise.resolve(null),
    edgeTrayRemove: () => {},
    edgeTrayClear: () => {},
    edgeTrayAct: () => {},
    edgeTrayFiles: () => Promise.resolve([]),
    edgeTrayRecipes: () => Promise.resolve([]),
    edgeTrayRecipe: () => {},
    // The service asks the screen itself whenever it needs to know.
    refresh: () => {},
  };
}
