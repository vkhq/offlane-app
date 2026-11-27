import { createRoot } from 'react-dom/client';

// Noto Sans, bundled with the app (Fontsource, SIL Open Font License), as in
// the main window.
import '@fontsource-variable/noto-sans';
import './launcher.css';

import { LauncherApp } from './LauncherApp';

createRoot(document.getElementById('root')!).render(<LauncherApp />);
