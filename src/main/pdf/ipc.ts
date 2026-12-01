// The calls a main window page makes on window.pdf. Each is answered only
// for the app's own page, with the IpcResult envelope (the handler comes
// from `fromOrigin`), and everything the page sends is checked in docs.ts.
// A PDF belongs to the page that opened it: when that page goes, by its
// window closing, a reload or its process ending, all it held is let go of.
//
// No Electron value is imported: the way a handler is registered is passed
// in, so unit tests call the handlers directly.
import { PDF_IPC, type PdfOpened } from '../../shared/pdf/types';
import type { PdfDocs } from './docs';

/** The part of a page's WebContents used here. */
export interface PdfPage {
  id: number;
  once(event: 'destroyed', listener: () => void): unknown;
  on(
    event: 'did-navigate' | 'render-process-gone',
    listener: () => void,
  ): unknown;
}

/** Registers a handler that is told which page asked, as `fromOrigin`'s
 *  `handleFrom` does. */
export type HandleFrom = <A extends unknown[], R>(
  channel: string,
  fn: (sender: PdfPage, ...args: A) => R | Promise<R>,
) => void;

export function registerPdfIpc(deps: {
  handleFrom: HandleFrom;
  docs: PdfDocs;
}): void {
  const { handleFrom, docs } = deps;
  const watched = new WeakSet<PdfPage>();

  /** Lets go of a page's PDFs once it goes; watched once per page. */
  function watch(page: PdfPage) {
    if (watched.has(page)) return;
    watched.add(page);
    const { id } = page;
    const letGo = () => docs.closeAll(id);
    page.once('destroyed', letGo);
    // A new page in the same window starts with nothing open.
    page.on('did-navigate', letGo);
    page.on('render-process-gone', letGo);
  }

  handleFrom(PDF_IPC.open, (page, token: unknown): Promise<PdfOpened> => {
    watch(page);
    return docs.open(page.id, token);
  });
  handleFrom(PDF_IPC.close, (page, id: unknown) => {
    docs.close(page.id, id);
    return null;
  });
}
