// What the menu bar icon's menu lists. No Electron import but its types, so
// unit tests can load it.
import type { MenuItemConstructorOptions } from 'electron';

import type { LauncherMenu } from 'offlane-core/shared/core/launcherApi';
import type { JobStatus } from 'offlane-core/shared/types';
import type { TrayState as CoreTrayState } from 'offlane-core/dist/types/src/launcher/menu.js';

/** What the menu lists, with what the core is doing in the background
 *  when it runs in its own process. */
export type TrayState = CoreTrayState & Pick<LauncherMenu, 'background'>;

/** The longest file name shown whole. */
const MAX_NAME = 40;

/** Downloads being worked on; those waiting their turn aren't. */
const RUNNING: readonly JobStatus[] = ['probing', 'downloading', 'processing'];

export interface TrayActions {
  openLauncher(): void;
  openDownloads(): void;
  openSettings(): void;
  /** Settings › Background. */
  openBackground(): void;
  cancelTimer(id: string): void;
  pauseClipboard(): void;
  resumeClipboard(): void;
  /** Lets the Mac sleep again. */
  stopAwake(): void;
}

/** A long name loses its middle, so its ending still tells what it is; and
 *  menus take a single & for a shortcut key. */
export function menuName(name: string): string {
  const letters = [...name];
  const half = Math.floor((MAX_NAME - 1) / 2);
  const short =
    letters.length > MAX_NAME
      ? `${letters.slice(0, MAX_NAME - 1 - half).join('')}…${letters.slice(-half).join('')}`
      : name;
  return short.replaceAll('&', '&&');
}

export function trayMenu(
  {
    hotkey,
    downloads,
    runs = [],
    timers,
    clipboard,
    awake,
    background,
  }: TrayState,
  actions: TrayActions,
): MenuItemConstructorOptions[] {
  const running = downloads.filter(({ status }) =>
    RUNNING.includes(status),
  ).length;
  return [
    {
      label: 'Open Launcher',
      click: () => actions.openLauncher(),
      // Only shown: the hotkey is held elsewhere.
      ...(hotkey && { accelerator: hotkey, registerAccelerator: false }),
    },
    { type: 'separator' },
    ...(timers.length === 0
      ? []
      : [
          { type: 'header' as const, label: 'Timers' },
          ...timers.map(({ id, name, ends }) => ({
            label: `${menuName(name)}, ends at ${ends}`,
            submenu: [
              { label: 'Cancel Timer', click: () => actions.cancelTimer(id) },
            ],
          })),
          { type: 'separator' as const },
        ]),
    // While the Mac is kept awake, how, as the core says it ("Staying
    // Awake Until 15:42"), with a way to stop, as a timer has.
    ...(awake
      ? [
          {
            label: menuName(awake),
            submenu: [
              {
                label: 'Stop Staying Awake',
                click: () => actions.stopAwake(),
              },
            ],
          },
          { type: 'separator' as const },
        ]
      : []),
    {
      label: `Downloads: ${running || 'None'} Running`,
      click: () => actions.openDownloads(),
    },
    // What the core is doing in the background, which goes on after the
    // app quits: "Background: 2 Jobs", and toolkit and engine downloads,
    // each opening Settings › Background.
    ...[
      ...(background?.jobsLine ? [background.jobsLine] : []),
      ...(background?.downloads ?? []),
    ].map((line) => ({
      label: menuName(line),
      click: () => actions.openBackground(),
    })),
    // The launcher's runs, each shown in the launcher when picked.
    ...runs.map(({ title, detail }) => ({
      label: menuName(title),
      sublabel: detail,
      click: () => actions.openLauncher(),
    })),
    ...(clipboard === 'off'
      ? []
      : [
          clipboard === 'paused'
            ? {
                label: 'Resume Clipboard History',
                click: () => actions.resumeClipboard(),
              }
            : {
                label: 'Pause Clipboard History for 5 Minutes',
                click: () => actions.pauseClipboard(),
              },
        ]),
    { type: 'separator' },
    { label: 'Launcher Settings…', click: () => actions.openSettings() },
  ];
}
