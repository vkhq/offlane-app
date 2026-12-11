// SPDX-License-Identifier: GPL-3.0-or-later
// The first code main runs. Started with --core, the app's binary is
// Offlane's core: only the core's own entry is loaded, which sets its own
// profile folder and keeps out of the Dock before Electron is ready, so
// none of the app's windows, menus, hotkeys or single-instance lock is
// ever made in it. Otherwise this is the app, whose code is index.ts.
import { app, systemPreferences } from 'electron';
import { existsSync, rmSync } from 'node:fs';

import { brand } from 'offlane-core/shared/brand';

import { coreDir, devUserData, loadCoreMain, wantsCore } from './core';
import { turnOffWindowRestore } from './windowRestore';

// `npm run dev` keeps the app and its core apart from the installed app's,
// set before anything reads the data folder; the core it starts inherits
// the same environment, so finds the same folder.
const devData = devUserData(
  app.isPackaged,
  process.env,
  app.getPath('appData'),
);
if (devData) app.setPath('userData', devData);

if (wantsCore(process.argv)) {
  const dir = coreDir({
    isPackaged: app.isPackaged,
    mainDir: __dirname,
    env: process.env,
    cwd: process.cwd(),
  });
  try {
    // runCore writes down why it couldn't start and ends the process itself,
    // with the code its starter should see: 0 under launchd when another
    // core is already serving, so launchd doesn't start it again every few
    // seconds, else 1. What it lets through after is only written down:
    // ending the process here too would replace that code with 1.
    loadCoreMain(dir)
      .runCore()
      .catch((error: unknown) => {
        console.error("Offlane's core couldn't start:", error);
      });
  } catch (error) {
    console.error("Offlane's core couldn't start:", error);
    app.exit(1);
  }
} else {
  // Before anything else of the app: macOS's alert about reopening windows
  // after the app was ended while starting comes before Electron is ready.
  // The core shares the app's user defaults, so this covers it too.
  turnOffWindowRestore({
    platform: process.platform,
    packaged: app.isPackaged,
    home: app.getPath('home'),
    bundleId: brand.appBundleId,
    defaults: {
      read: (key) => systemPreferences.getUserDefault(key, 'string'),
      write: (key, value) =>
        systemPreferences.setUserDefault(key, 'boolean', value),
    },
    exists: existsSync,
    remove: (folder) => rmSync(folder, { recursive: true, force: true }),
    log: (line) => console.error(line),
  });
  // Required here, not imported, so that none of the app's modules loads
  // in the core.
  require('./index');
}
