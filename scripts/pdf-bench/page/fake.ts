// window.pdf on the bench: the same calls the app's preload gives a page,
// answered by the bench's server instead of main. Each call is sent as JSON
// and answers with the same envelope main's handlers use, unwrapped the same
// way, so a screen sees the same values and the same errors.
//
// Calls the bench can't answer yet are still here, and fail as a call main
// refused would, so a screen that makes one finds out plainly.

import type { IpcResult } from 'offlane-core/shared/ipc';
import type { PresetName } from 'offlane-core/shared/pdf/compress';
import type { Box } from 'offlane-core/shared/pdf/jobs';
import type { OutHow, OutPage, PagesOut } from 'offlane-core/shared/pdf/out';
import type {
  CompressCompared,
  CompressEstimate,
} from 'offlane-core/shared/pdf/looks';
import type {
  PdfId,
  PdfOnDisk,
  PdfOpened,
} from 'offlane-core/shared/pdf/types';
import type { PageWeights } from 'offlane-core/shared/pdf/weights';
import type { MetadataFound } from 'offlane-core/shared/pdf/metadata';

/** The calls a page makes on window.pdf. */
export interface PdfApi {
  open(token: string): Promise<PdfOpened>;
  unlock(id: PdfId, password: string): Promise<PdfOpened>;
  close(id: PdfId): void;
  outline(id: PdfId): Promise<unknown[]>;
  text(id: PdfId, page: number): Promise<unknown>;
  search(id: PdfId, query: string, from?: number): Promise<unknown[]>;
  fields(id: PdfId): Promise<unknown[]>;
  links(id: PdfId, page: number): Promise<unknown[]>;
  openLink(id: PdfId, page: number, index: number): Promise<boolean>;
  setSecret(id: PdfId | null, password: string): Promise<string>;
  setSecrets(ids: PdfId[]): Promise<string>;
  onDisk(id: PdfId): Promise<PdfOnDisk>;
  reload(id: PdfId): Promise<PdfOpened>;
  reveal(id: PdfId): Promise<null>;
  estimate(id: PdfId): Promise<CompressEstimate>;
  compare(
    id: PdfId,
    page: number,
    preset: PresetName,
    width: number,
  ): Promise<CompressCompared>;
  weights(id: PdfId): Promise<PageWeights>;
  pagesOut(pages: OutPage[], how: OutHow): Promise<PagesOut>;
  metadata(id: PdfId): Promise<MetadataFound>;
  ink(id: PdfId, page: number): Promise<Box | null>;
}

/** Makes one call and unwraps its envelope, as the preload does. */
async function call<T>(name: string, ...args: unknown[]): Promise<T> {
  const response = await fetch(`/pdf/call/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const result = (await response.json()) as IpcResult<T>;
  if (result.ok) return result.value;
  // Only an Error's message crosses the app's bridge, so only that here.
  throw new Error(result.error.message);
}

const pdf: PdfApi = {
  open: (token) => call('open', token),
  unlock: (id, password) => call('unlock', id, password),
  close: (id) => {
    // Nothing waits for a close; one that fails leaves the bench's
    // document open until it closes the least used.
    call('close', id).catch(() => {});
  },
  outline: (id) => call('outline', id),
  text: (id, page) => call('text', id, page),
  search: (id, query) => call('search', id, query),
  fields: (id) => call('fields', id),
  links: (id, page) => call('links', id, page),
  openLink: (id, page, index) => call('openLink', id, page, index),
  setSecret: (id, password) => call('setSecret', id, password),
  setSecrets: (ids) => call('setSecrets', ids),
  onDisk: (id) => call('onDisk', id),
  reload: (id) => call('reload', id),
  reveal: (id) => call('reveal', id),
  estimate: (id) => call('estimate', id),
  compare: (id, page, preset, width) =>
    call('compare', id, page, preset, width),
  weights: (id) => call('weights', id),
  pagesOut: (pages, how) => call('pagesOut', pages, how),
  metadata: (id) => call('metadata', id),
  ink: (id, page) => call('ink', id, page),
};

/** Puts the fake where the app's preload puts the real one. */
export function installPdf() {
  Object.assign(window, { pdf });
}

/** window.pdf, typed, for stories to call as a screen would. */
export function pdfApi(): PdfApi {
  return (window as unknown as { pdf: PdfApi }).pdf;
}
