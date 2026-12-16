// SPDX-License-Identifier: GPL-3.0-or-later
// The first page of a PDF a run made, as a picture for its result card.
// The PDF is opened as any PDF screen opens one, by the token main gives
// for the run's result, so the page never learns its path; the picture is
// one of the page pictures those screens show (see pageUrl). It is let go
// of as soon as the picture has come, so a list of results holds no PDF
// open. No Electron, Node or React import, so the unit tests load it.

import { type PageWidth, pageUrl } from 'offlane-core/shared/pdf/pageUrl';
import type { PdfId, PdfOpened } from 'offlane-core/shared/pdf/types';

/** What making a cover needs of the app, passed in so tests can fake it. */
export interface CoverApi {
  /** A run's result, by the run's id and the result's place, as a token. */
  outputFile: (id: string, index: number) => Promise<{ token: string }>;
  open: (token: string) => Promise<PdfOpened>;
  close: (id: PdfId) => void;
  /** Loads a picture's URL, and keeps it while the card shows it. */
  load: (url: string) => Promise<void>;
}

/**
 * The URL of the first page's picture, `width` pixels wide, of the first
 * PDF the run `jobId` made, once it has loaded; null for one that is
 * locked, couldn't be opened, or has no pages. The PDF is closed whatever
 * comes of it.
 */
export async function coverOf(
  api: CoverApi,
  jobId: string,
  width: PageWidth,
): Promise<string | null> {
  const saved = await api.outputFile(jobId, 0);
  const opened = await api.open(saved.token);
  if (opened.state === 'locked') {
    api.close(opened.id);
    return null;
  }
  if (opened.state !== 'ready') return null;
  const { info } = opened;
  try {
    if (info.pages.length === 0) return null;
    const url = pageUrl({
      id: info.id,
      page: 0,
      width,
      version: info.version,
      priority: 'visible',
    });
    await api.load(url);
    return url;
  } finally {
    api.close(info.id);
  }
}
