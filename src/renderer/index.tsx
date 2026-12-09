import { createRoot } from 'react-dom/client';

import { ActivityBoard } from './activity/ActivityBoard';
import { App } from './app/App';
import { basename } from './app/basename';
// Noto Sans, bundled with the app (Fontsource, SIL Open Font License).
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans';
import './index.css';
import { loadRememberedSettings } from './rememberedSettings';
import { ACTIVITY_ROUTE } from '../shared/launcher/activityBoard';

const root = createRoot(document.getElementById('root')!);
// The Activity Board's window is this page on a route of its own, and draws
// the board alone: no tabs, no sidebar and no tools.
if (location.pathname === `${basename}${ACTIVITY_ROUTE}`) {
  root.render(<ActivityBoard />);
} else {
  // With the window's own translucent material behind it, the page leaves
  // the sidebar's background clear so the material shows (see index.css).
  // A plain browser has no bridge and keeps the painted wash. The board's
  // window has no such material.
  if (window.app?.vibrancy) {
    document.documentElement.classList.add('vibrant');
  }
  // What each tool was last run with, read before any tool's page shows.
  loadRememberedSettings();
  root.render(<App />);
}
