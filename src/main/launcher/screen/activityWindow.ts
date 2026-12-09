// SPDX-License-Identifier: GPL-3.0-or-later
// The Activity Board's window: one at a time, of the main window's page on
// a route of its own, which draws only the board (see renderer/index.tsx).
// Opened from a gauge's menu or from Settings; opening it again brings the
// one there is forward. It stops the core reading the Mac for it as it
// closes (see ../activityIpc.ts).
import { routeWindow } from '../../routeWindow';

export interface ActivityWindowDeps {
  /** The board's address: the main window's page, on the board's route. */
  url: string;
  /** What every URL of the main window's page starts with: the window
   *  never goes anywhere else. */
  origin: string;
  /** The main window's preload, which gives the board its messages. */
  preload: string;
}

/** The board's window, made when first opened. */
export const activityWindow = (deps: ActivityWindowDeps) =>
  routeWindow({
    ...deps,
    title: 'Activity Board',
    width: 880,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    label: 'activity',
  });
