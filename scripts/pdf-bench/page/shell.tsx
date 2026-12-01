// What every story page starts with: the app's fonts, window.pdf answered
// by the bench, pictures of pages served from the bench's own origin, and
// the story drawn into #root as the app draws itself.

import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans';
import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';

import { plainPageBase, setPageBase } from '../../../src/shared/pdf/pageUrl';
import { installPdf } from './fake';

export function mount(Story: ComponentType) {
  installPdf();
  setPageBase(plainPageBase);
  createRoot(document.getElementById('root')!).render(<Story />);
}
