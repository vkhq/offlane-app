import { Menu, type MenuItemConstructorOptions } from 'electron';

/**
 * macOS's menu bar: Electron's own, but for how it quits. Cmd+Q leaves the
 * launcher running, as it outlives the window; Cmd+Option+Q quits it all.
 */
export function setAppMenu(
  name: string,
  actions: { close: () => void; quit: () => void },
): void {
  const app: MenuItemConstructorOptions[] = [
    { role: 'about' },
    { type: 'separator' },
    { role: 'services' },
    { type: 'separator' },
    { role: 'hide' },
    { role: 'hideOthers' },
    { role: 'unhide' },
    { type: 'separator' },
    {
      label: `Quit ${name}`,
      accelerator: 'Command+Q',
      click: actions.close,
    },
    {
      label: `Quit ${name} and Launcher`,
      accelerator: 'Command+Option+Q',
      click: actions.quit,
    },
  ];
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: name, submenu: app },
      { role: 'fileMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
  );
}
