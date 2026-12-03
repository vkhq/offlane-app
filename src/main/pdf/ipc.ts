// The calls a main window page makes on window.pdf. Each channel is one PDF
// method (registered by the core), answered through
// the app's channel adapter for the app's own page only, with the IpcResult
// envelope. The few that do something on the screen (showing a file in the
// Finder, opening a link, dragging or copying pages) ask the method first
// and do the rest here.
//
// A PDF belongs to the page that opened it: when that page goes, by its
// window closing, a reload or its process ending, all it held is let go of,
// passwords too.
//
// No Electron value is imported: the ways handlers are registered are
// passed in, so unit tests call the handlers through fakes.
import type { Registry } from 'offlane-core/dist/core.js';
import type { PdfMethods } from 'offlane-core/dist/types/src/methods/pdf.js';
import { localOwner, type OwnerKey } from 'offlane-core/shared/core/owner';
import { PDF_IPC } from 'offlane-core/shared/pdf/types';
import type { PagesOut } from 'offlane-core/shared/pdf/out';
import { callForPage, type ipcAdapter } from '../ipc/adapter';

/** Said of a way out the page asks for that isn't one, as the core says it
 *  of pages it can't take out. */
export const OUT_REFUSED = 'Offlane can’t take those pages out.';

/** The part of a page's WebContents used here. */
export interface PdfPage {
  id: number;
  once(event: 'destroyed', listener: () => void): unknown;
  on(
    event: 'did-navigate' | 'render-process-gone',
    listener: () => void,
  ): unknown;
}

/** What the PDF handlers give back to whoever wires them up. */
export interface PdfIpc {
  /** Lets go of what `page` had open once it goes; each page is watched
   *  once, however often it is given. */
  watch(page: PdfPage): void;
  /** Lets go of everything every page on `connection` had open: PDFs,
   *  passwords, tickets not yet claimed, searches and work under way. */
  forgetConnection(connection: string): void;
}

/** The owner key of one of the app's own pages, by its window. */
const own = (page: Pick<PdfPage, 'id'>): OwnerKey => localOwner(page.id);

/** Registers a handler that is told which page asked, as `fromOrigin`'s
 *  `handleFrom` does. */
export type HandleFrom = <A extends unknown[], R>(
  channel: string,
  fn: (sender: PdfPage, ...args: A) => R | Promise<R>,
) => void;

export type PdfIpcDeps = {
  /** The app's one table of methods, which holds the PDF methods. */
  registry: Registry;
  /** What lets go of a page's PDFs when it goes. */
  methods: Pick<PdfMethods, 'dropOwner' | 'forgetConnection'>;
  /** Whether making a PDF smaller can be looked at first, and pages taken
   *  out as a PDF of their own: their channels are answered only then. */
  looks: boolean;
  out: boolean;
  /** Answers a channel with a method, for the app's page only. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  /** For the calls that do screen work after their method. */
  handleFrom: HandleFrom;
  /** Shows a file in the Finder. Main's own: the path never goes back. */
  reveal?: (path: string) => void;
  /** Opens a web or email address in the person's own app for it. Only
   *  ever given an address read from the PDF, and checked again. */
  openAddress?: (address: string) => Promise<void>;
  /** Drags `file` out of the window `owner`, if a button is still held;
   *  whether it did. None: nothing is dragged. */
  drag?: (owner: OwnerKey, file: string) => Promise<boolean>;
  /** Puts `file` on the clipboard, as the Finder copies a file. */
  copy?: (file: string) => Promise<void>;
};

export function registerPdfIpc(deps: PdfIpcDeps): PdfIpc {
  const { registry, ipcHandle, handleFrom, methods } = deps;
  const watched = new WeakSet<PdfPage>();

  const byId = (id: unknown) => ({ id });
  const byIdAt = (id: unknown, at: unknown) => ({ id, at });
  ipcHandle(PDF_IPC.open, 'pdf.open', (token) => ({ token }));
  ipcHandle(PDF_IPC.close, 'pdf.close', byId);
  ipcHandle(PDF_IPC.unlock, 'pdf.unlock', (id, password) => ({
    id,
    password,
  }));
  ipcHandle(PDF_IPC.setSecret, 'pdf.setSecret', (id, password) => ({
    id,
    password,
  }));
  ipcHandle(PDF_IPC.setSecrets, 'pdf.setSecrets', (ids) => ({ ids }));
  ipcHandle(PDF_IPC.outline, 'pdf.outline', byId);
  ipcHandle(PDF_IPC.text, 'pdf.text', byIdAt);
  ipcHandle(PDF_IPC.search, 'pdf.search', (id, query, from) => ({
    id,
    query,
    from,
  }));
  ipcHandle(PDF_IPC.fields, 'pdf.fields', byId);
  ipcHandle(PDF_IPC.links, 'pdf.links', byIdAt);
  ipcHandle(PDF_IPC.ink, 'pdf.ink', byIdAt);
  ipcHandle(PDF_IPC.weights, 'pdf.weights', byId);
  ipcHandle(PDF_IPC.metadata, 'pdf.metadata', byId);
  ipcHandle(PDF_IPC.onDisk, 'pdf.onDisk', byId);
  ipcHandle(PDF_IPC.reload, 'pdf.reload', byId);
  ipcHandle(PDF_IPC.locale, 'pdf.locale');

  // A link that goes out of the PDF is opened here, in the person's own
  // app for it, once the method has read it from the PDF again and said
  // it may be: false when it was too soon after the last.
  handleFrom(
    PDF_IPC.openLink,
    async (page, id: unknown, at: unknown, index: unknown) => {
      const address = await callForPage<string | null>(
        registry,
        page,
        'pdf.linkToOpen',
        { id, at, index },
      );
      if (address === null || !deps.openAddress) return false;
      await deps.openAddress(address);
      return true;
    },
  );

  // Shown in the Finder: only the page's own PDFs; the path stays here.
  handleFrom(PDF_IPC.reveal, async (page, id: unknown) => {
    const file = await callForPage<string>(registry, page, 'pdf.filePath', {
      id,
    });
    deps.reveal?.(file);
    return null;
  });

  // How making a PDF smaller would come out, before it is made.
  if (deps.looks) {
    ipcHandle(PDF_IPC.estimate, 'pdf.estimate', byId);
    ipcHandle(PDF_IPC.compare, 'pdf.compare', (id, at, preset, width) => ({
      id,
      at,
      preset,
      width,
    }));
  }

  // Pages dragged or copied out as a PDF of their own: the method makes
  // the file, and it is dragged or copied here. One that nothing will read
  // (let go of before it was ready, or not copied) is removed at once.
  if (deps.out) {
    handleFrom(
      PDF_IPC.pagesOut,
      async (page, pages: unknown, how: unknown): Promise<PagesOut> => {
        if (how !== 'drag' && how !== 'copy') throw new Error(OUT_REFUSED);
        const { made } = await callForPage<{ made: string }>(
          registry,
          page,
          'pdf.makePages',
          { pages },
        );
        const discard = () =>
          callForPage(registry, page, 'pdf.discardMade', { made }).catch(
            () => {},
          );
        let done: PagesOut;
        try {
          const file = await callForPage<string>(
            registry,
            page,
            'pdf.madeFile',
            { made },
          );
          if (how === 'copy') {
            if (!deps.copy) throw new Error(OUT_REFUSED);
            await deps.copy(file);
            done = 'copied';
          } else {
            done = (await deps.drag?.(own(page), file)) ? 'started' : 'let-go';
          }
        } catch (error) {
          await discard();
          throw error;
        }
        if (done === 'let-go') await discard();
        return done;
      },
    );
  }

  return {
    watch(page) {
      if (watched.has(page)) return;
      watched.add(page);
      const letGo = () => methods.dropOwner(own(page));
      page.once('destroyed', letGo);
      // A new page in the same window starts with nothing open.
      page.on('did-navigate', letGo);
      page.on('render-process-gone', letGo);
    },
    forgetConnection: (connection) => methods.forgetConnection(connection),
  };
}
