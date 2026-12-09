// SPDX-License-Identifier: GPL-3.0-or-later
// Pad's page, in its own window (see main/pad/window.ts). It reaches the
// core's pages only through its preload's `window.pad`.
import { createRoot } from 'react-dom/client';

// Noto Sans, bundled with the app (Fontsource, SIL Open Font License), as
// in the main window.
import '@fontsource-variable/noto-sans';
// What the editor itself needs drawn: spaces kept, the selected picture.
import 'prosemirror-view/style/prosemirror.css';
import './pad.css';

import type { PadApi } from '../../shared/pad/api';
import { PadApp } from './PadApp';

const { pad } = window as unknown as { pad: PadApi };

createRoot(document.getElementById('root')!).render(<PadApp api={pad} />);
