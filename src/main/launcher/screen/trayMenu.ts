// What the menu bar icon's menu lists. No Electron import but its types, so
// unit tests can load it.
import path from 'node:path';

import type { MenuItemConstructorOptions } from 'electron';

import type { LauncherMenu } from 'offlane-core/shared/core/launcherApi';
import type { JobStatus } from 'offlane-core/shared/types';
import type { TrayState as CoreTrayState } from 'offlane-core/dist/types/src/launcher/menu.js';

/** What the menu lists, with what the core is doing in the background
 *  when it runs in its own process. */
export type TrayState = CoreTrayState & Pick<LauncherMenu, 'background'>;

/** How many of the files Offlane made lately are listed, as the core's
 *  menu counts them. */
export const TRAY_OUTPUTS = 5;

/** The longest file name shown whole. */
const MAX_NAME = 40;

/** Downloads being worked on; those waiting their turn aren't. */
const RUNNING: readonly JobStatus[] = ['probing', 'downloading', 'processing'];

export interface TrayActions {
  openLauncher(): void;
  reveal(file: string): void;
  openDownloads(): void;
  openSettings(): void;
  /** Settings › Background. */
  openBackground(): void;
  cancelTimer(id: string): void;
  pauseClipboard(): void;
  resumeClipboard(): void;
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
    outputs,
    downloads,
    runs = [],
    timers,
    clipboard,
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
    { type: 'header', label: 'Recent Outputs' },
    ...(outputs.length === 0
      ? [{ label: 'None Yet', enabled: false }]
      : outputs.slice(0, TRAY_OUTPUTS).map((file) => ({
          label: menuName(path.basename(file)),
          toolTip: 'Show in Finder',
          click: () => actions.reveal(file),
        }))),
    { type: 'separator' },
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
