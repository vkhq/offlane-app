// SPDX-License-Identifier: GPL-3.0-or-later
// The first code main runs. Started with --core, the app's binary is
// Offlane's core: only the core's own entry is loaded, which sets its own
// profile folder and keeps out of the Dock before Electron is ready, so
// none of the app's windows, menus, hotkeys or single-instance lock is
// ever made in it. Otherwise this is the app, whose code is index.ts.
import { app } from 'electron';

import { coreDir, loadCoreMain, wantsCore } from './core';

if (wantsCore(process.argv)) {
  const dir = coreDir({
    isPackaged: app.isPackaged,
    mainDir: __dirname,
    env: process.env,
    cwd: process.cwd(),
  });
  try {
    // runCore writes down why it couldn't start and exits with 1 itself;
    // anything it lets through ends the process the same way.
    loadCoreMain(dir)
      .runCore()
      .catch((error: unknown) => {
        console.error("Offlane's core couldn't start:", error);
        app.exit(1);
      });
  } catch (error) {
    console.error("Offlane's core couldn't start:", error);
    app.exit(1);
  }
} else {
  // Required here, not imported, so that none of the app's modules loads
  // in the core.
  require('./index');
}
