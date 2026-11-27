import { BrowserWindow, screen } from 'electron';

declare const LAUNCHER_WINDOW_WEBPACK_ENTRY: string;
declare const LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

/** The panel's width, and its height while it shows only the search row
 *  (the page resizes it once it has results). */
const WIDTH = 750;
const HEIGHT = 56;

/** The launcher panel, and how main shows and hides it. */
export interface PanelControl {
  window: BrowserWindow;
  show(): void;
  hide(): void;
  toggle(): void;
  isVisible(): boolean;
}

/**
 * The panel's page: the dev server's address, or app:// when built. Always
 * the page's file, never its folder: app:// answers any path that isn't a
 * file with the main window's page (serveRenderer in ../index.ts).
 */
const pageUrl = () =>
  LAUNCHER_WINDOW_WEBPACK_ENTRY.startsWith('file:')
    ? 'app://bundle/launcher_window/index.html'
    : LAUNCHER_WINDOW_WEBPACK_ENTRY;

/**
 * Creates the launcher's floating panel, hidden. It lives as long as the
 * app: closing it only hides it, until the app is quitting.
 *
 * A 'panel' window takes keys over another app without bringing Offlane to
 * the front, and stays on the current Space, full-screen ones included, with
 * plain show().
 */
export function createPanel(isQuitting: () => boolean): PanelControl {
  const window = new BrowserWindow({
    type: 'panel',
    show: false,
    // Drawn while hidden, so its first showing isn't blank.
    paintWhenInitiallyHidden: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hiddenInMissionControl: true,
    hasShadow: true,
    roundedCorners: true,
    // macOS's popover material, kept active: the panel is shown while
    // another app stays the active one.
    vibrancy: 'popover',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    width: WIDTH,
    height: HEIGHT,
    webPreferences: {
      preload: LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Hidden, it keeps painting, so it can reset itself before it shows.
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  // Above other apps' windows, full-screen ones included, on every Space;
  // skipTransformProcessType keeps the Dock icon from flickering.
  window.setAlwaysOnTop(true, 'pop-up-menu');
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });

  // The panel's page never navigates or opens windows.
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Closing (Cmd+W in the panel, say) hides it; only quitting closes it.
  window.on('close', (event) => {
    if (isQuitting()) return;
    event.preventDefault();
    window.hide();
  });

  void window.loadURL(pageUrl());

  const show = () => {
    // On the display the pointer is on, centred, a little above the middle.
    const { workArea } = screen.getDisplayNearestPoint(
      screen.getCursorScreenPoint(),
    );
    window.setBounds({
      x: Math.round(workArea.x + (workArea.width - WIDTH) / 2),
      y: workArea.y + Math.round(workArea.height * 0.22),
      width: WIDTH,
      height: window.getBounds().height,
    });
    window.show();
    window.focus();
  };
  const hide = () => window.hide();
  const isVisible = () => !window.isDestroyed() && window.isVisible();

  return {
    window,
    show,
    hide,
    toggle: () => (isVisible() ? hide() : show()),
    isVisible,
  };
}
