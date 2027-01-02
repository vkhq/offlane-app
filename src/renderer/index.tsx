import { createRoot } from 'react-dom/client';

import { ActivityBoard } from './activity/ActivityBoard';
import { DiskTidy } from './tidy/DiskTidy';
import { App } from './app/App';
import { followLook } from './appLook';
import { followAccent } from './focusRing';
import { basename } from './app/basename';
// Noto Sans, bundled with the app (Fontsource, SIL Open Font License).
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans';
import './index.css';
import { loadRememberedSettings } from './rememberedSettings';
import { ACTIVITY_ROUTE } from '../shared/launcher/activityBoard';
import { TIDY_ROUTE } from '../shared/launcher/diskTidy';
import { MEETING_ROUTE } from '../shared/meetings';
import { MeetingWindow } from './meetings/MeetingWindow';

const root = createRoot(document.getElementById('root')!);
// The Activity Board's window and Disk Tidy's are this page on routes of
// their own, and each draws itself alone: no tabs, no sidebar and no tools.
if (location.pathname === `${basename}${ACTIVITY_ROUTE}`) {
  root.render(<ActivityBoard />);
} else if (location.pathname === `${basename}${TIDY_ROUTE}`) {
  root.render(<DiskTidy />);
} else if (location.pathname === `${basename}${MEETING_ROUTE}`) {
  // Record Meeting's window, likewise: the meeting and its transcript.
  root.render(<MeetingWindow />);
} else {
  // With the window's own translucent material behind it, the page leaves
  // the sidebar's background clear so the material shows (see index.css).
  // A plain browser has no bridge and keeps the painted wash. The board's
  // window has no such material.
  if (window.app?.vibrancy) {
    document.documentElement.classList.add('vibrant');
    // The material goes dark with macOS, so the page stays clear in Dark
    // Mode too.
    if (window.app.materialFollowsLook) {
      document.documentElement.classList.add('material-follows');
    }
  }
  // The main window follows macOS's appearance, light or dark, as it
  // changes. The other windows this page draws stay light for now.
  followLook(
    document.documentElement,
    window.app,
    window.matchMedia?.('(prefers-color-scheme: dark)'),
  );
  // Its focus ring is in the Mac's accent colour where that is strong enough.
  followAccent(document.documentElement, window.app);
  // What each tool was last run with, read before any tool's page shows.
  loadRememberedSettings();
  root.render(<App />);
}
