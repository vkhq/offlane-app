// The calls a main window page makes on window.pdf. Each is answered only
// for the app's own page, with the IpcResult envelope (the handler comes
// from `fromOrigin`), and everything the page sends is checked in docs.ts.
// A PDF belongs to the page that opened it: when that page goes, by its
// window closing, a reload or its process ending, all it held is let go of,
// passwords too.
//
// A password comes from the page only to unlock a PDF or to get a ticket
// for a run (see secrets.ts); it is never said back, in an answer or an
// error.
//
// No Electron value is imported: the way a handler is registered is passed
// in, so unit tests call the handlers directly.
import {
  localOwner,
  onConnection,
  type OwnerKey,
} from '../../shared/core/owner';
import { isPassword } from '../../shared/pdf/jobs';
import { webAddress } from '../../shared/pdf/links';
import { PDF_IPC, type PdfOpened } from '../../shared/pdf/types';
import type { PdfDocs } from './docs';
import type { PdfLooks } from './looks';
import { PdfError, isPdfId } from './messages';
import type { PdfOut } from './out';
import { PdfReading } from './reading';
import type { PdfSecrets } from './secrets';

/** Said of a password that can't be one: too long, or not text. */
export const NOT_A_PASSWORD =
  'That password is too long. Passwords can be up to 127 bytes.';
/** Said when a ticket is asked for with nothing to stand for. */
export const NO_PASSWORD = 'Type a password first.';
/** Said of a PDF the page names that it doesn't have open. */
export const NOT_OPEN = 'That PDF isn’t open any more.';
/** Said when a PDF named for its password isn't open, or has none. */
export const NO_KEPT_PASSWORD =
  'This PDF wasn’t opened with a password. Open it again.';

/** Said when a link the page names isn't one on that page that may be
 *  opened. */
export const NO_LINK = 'That link can’t be opened.';
/** The fewest milliseconds between two links opened from one window. */
export const OPEN_EVERY = 1000;
/** Past the most links a page is told of, no link is looked for. */
const MAX_LINKS_ASKED = 10_000;

/** The most files one run's ticket can name: as many as a run may take. */
export const MAX_RUN_FILES = 1000;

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

export function registerPdfIpc(deps: {
  handleFrom: HandleFrom;
  docs: PdfDocs;
  secrets: Pick<
    PdfSecrets,
    | 'ticket'
    | 'ticketForFiles'
    | 'forDoc'
    | 'pace'
    | 'dropOwner'
    | 'forgetConnection'
  >;
  /** Shows a file in the Finder. Main's own: the path never goes back. */
  reveal?: (path: string) => void;
  /** How making a PDF smaller would come out. */
  looks?: Pick<
    PdfLooks,
    'estimate' | 'compare' | 'dropOwner' | 'forgetConnection'
  >;
  /** Opens a web or email address in the person's own app for it. Only
   *  ever given an address read from the PDF here, and checked again. */
  openAddress?: (address: string) => Promise<void>;
  /** The Mac's region and language, as it writes dates. */
  locale?: () => string;
  /** The time now, in milliseconds; tests give their own. */
  now?: () => number;
  /** Pages taken out as a PDF of their own. */
  out?: Pick<PdfOut, 'out' | 'dropOwner' | 'forgetConnection'>;
}): PdfIpc {
  const { handleFrom, docs, secrets } = deps;
  const watched = new WeakSet<PdfPage>();
  const reading = new PdfReading(docs);

  /** Lets go of a page's PDFs once it goes; watched once per page. */
  function watch(page: PdfPage) {
    if (watched.has(page)) return;
    watched.add(page);
    const owner = own(page);
    const letGo = () => {
      reading.stopAll(owner);
      lastOpened.delete(owner);
      deps.looks?.dropOwner(owner);
      deps.out?.dropOwner(owner);
      docs.closeAll(owner);
      secrets.dropOwner(owner);
    };
    page.once('destroyed', letGo);
    // A new page in the same window starts with nothing open.
    page.on('did-navigate', letGo);
    page.on('render-process-gone', letGo);
  }

  handleFrom(PDF_IPC.open, (page, token: unknown): Promise<PdfOpened> => {
    watch(page);
    return docs.open(own(page), token);
  });
  handleFrom(PDF_IPC.close, (page, id: unknown) => {
    reading.stop(own(page), id);
    docs.close(own(page), id);
    return null;
  });
  handleFrom(
    PDF_IPC.unlock,
    async (page, id: unknown, password: unknown): Promise<PdfOpened> => {
      if (!isPassword(password)) throw new PdfError(NOT_A_PASSWORD);
      if (!isPdfId(id)) throw new PdfError('That PDF isn’t open any more.');
      // One try at a time, and not too often: guessing stays slow. Whether
      // the id is this page's is checked after waiting, so even a wrong id
      // can't be tried quickly.
      await secrets.pace(own(page));
      return docs.unlock(own(page), id, password);
    },
  );
  handleFrom(
    PDF_IPC.setSecret,
    (page, id: unknown, password: unknown): string => {
      watch(page);
      if (!isPassword(password)) throw new PdfError(NOT_A_PASSWORD);
      if (id === null) {
        if (password === '') throw new PdfError(NO_PASSWORD);
        return secrets.ticket(own(page), password);
      }
      if (!isPdfId(id) || !docs.find(own(page), id)) {
        throw new PdfError('That PDF isn’t open any more.');
      }
      if (password !== '') return secrets.ticket(own(page), password);
      const kept = secrets.forDoc(own(page), id);
      if (kept === null) throw new PdfError(NO_KEPT_PASSWORD);
      return secrets.ticket(own(page), kept);
    },
  );

  // A run from a PDF screen names the passwords of all its files, in its
  // order, with one ticket: each open PDF's own, or none for one that
  // needed none. The page names its PDFs by id; their paths stay here.
  handleFrom(PDF_IPC.setSecrets, (page, ids: unknown): string => {
    watch(page);
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MAX_RUN_FILES ||
      !ids.every(isPdfId)
    ) {
      throw new PdfError(NOT_OPEN);
    }
    const files = ids.map((id) => {
      const found = docs.find(own(page), id);
      if (!found || found.locked) throw new PdfError(NOT_OPEN);
      return {
        path: found.path,
        password: secrets.forDoc(own(page), id) ?? '',
      };
    });
    return secrets.ticketForFiles(own(page), files);
  });

  // The words in a PDF: a page's text, a search, bookmarks and fields.
  handleFrom(PDF_IPC.outline, (page, id: unknown) =>
    reading.outline(own(page), id),
  );
  handleFrom(PDF_IPC.text, (page, id: unknown, at: unknown) =>
    reading.text(own(page), id, at),
  );
  handleFrom(
    PDF_IPC.search,
    (page, id: unknown, query: unknown, from: unknown) =>
      reading.search(own(page), id, query, from),
  );
  handleFrom(PDF_IPC.fields, (page, id: unknown) =>
    reading.fields(own(page), id),
  );

  // A page's links, and opening one that goes out of the PDF. The page
  // names the link by its PDF, page and place in that page's list, never
  // by its address: main reads the links again and opens only what the
  // PDF itself says, if it is still a web or email address. Not more often
  // than once a second for each window, so a page gone wrong can't open
  // one after another.
  handleFrom(PDF_IPC.links, (page, id: unknown, at: unknown) =>
    reading.links(own(page), id, at),
  );
  const now = deps.now ?? Date.now;
  const lastOpened = new Map<OwnerKey, number>();
  handleFrom(
    PDF_IPC.openLink,
    async (page, id: unknown, at: unknown, index: unknown) => {
      watch(page);
      if (
        typeof index !== 'number' ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= MAX_LINKS_ASKED
      ) {
        throw new PdfError(NO_LINK);
      }
      const links = await reading.links(own(page), id, at);
      const link = links[index];
      const address = link?.kind === 'web' ? webAddress(link.address) : null;
      if (!address) throw new PdfError(NO_LINK);
      const time = now();
      const last = lastOpened.get(own(page));
      if (last !== undefined && time - last < OPEN_EVERY) return false;
      lastOpened.set(own(page), time);
      if (!deps.openAddress) return false;
      await deps.openAddress(address);
      return true;
    },
  );

  // Where a page has anything drawn, so its white margins can be trimmed.
  handleFrom(PDF_IPC.ink, (page, id: unknown, at: unknown) =>
    reading.ink(own(page), id, at),
  );

  // What each page takes of its file, so a part's size can be told before
  // it is saved.
  handleFrom(PDF_IPC.weights, (page, id: unknown) =>
    reading.weights(own(page), id),
  );

  // What a PDF says about itself beside its pages, shown before any of it
  // is removed.
  handleFrom(PDF_IPC.metadata, (page, id: unknown) =>
    reading.metadata(own(page), id),
  );

  // Around a PDF screen's document: whether its file changed since it was
  // opened, opening it again, and showing it in the Finder. Only the
  // page's own PDFs are answered; the path stays here.
  handleFrom(PDF_IPC.onDisk, (page, id: unknown) => {
    const found = docs.onDisk(own(page), id);
    if (found === null) throw new PdfError(NOT_OPEN);
    return found;
  });
  handleFrom(PDF_IPC.reload, (page, id: unknown): Promise<PdfOpened> => {
    reading.stop(own(page), id);
    return docs.reload(own(page), id);
  });
  handleFrom(PDF_IPC.reveal, (page, id: unknown) => {
    const found = docs.find(own(page), id);
    if (!found) throw new PdfError(NOT_OPEN);
    deps.reveal?.(found.path);
    return null;
  });

  // How the Mac writes dates, which a page can't learn for itself: its
  // own language may be another. Only a plain tag is said.
  handleFrom(PDF_IPC.locale, () => {
    const locale = deps.locale?.() ?? '';
    return /^[A-Za-z0-9_-]{1,64}$/.test(locale) ? locale : '';
  });

  // How making a PDF smaller would come out, before it is made: only for
  // the page's own open PDFs, checked in looks.ts.
  const { looks } = deps;
  if (looks) {
    handleFrom(PDF_IPC.estimate, (page, id: unknown) => {
      watch(page);
      return looks.estimate(own(page), id);
    });
    handleFrom(
      PDF_IPC.compare,
      (page, id: unknown, at: unknown, preset: unknown, width: unknown) => {
        watch(page);
        return looks.compare(own(page), id, at, preset, width);
      },
    );
  }

  // Pages dragged or copied out as a PDF of their own: only the page's own
  // open PDFs, checked in out.ts.
  const { out } = deps;
  if (out) {
    handleFrom(PDF_IPC.pagesOut, (page, pages: unknown, how: unknown) => {
      watch(page);
      return out.out(own(page), pages, how);
    });
  }

  return {
    forgetConnection(connection) {
      reading.forgetConnection(connection);
      for (const owner of lastOpened.keys()) {
        if (onConnection(owner, connection)) lastOpened.delete(owner);
      }
      deps.looks?.forgetConnection(connection);
      deps.out?.forgetConnection(connection);
      docs.forgetConnection(connection);
      secrets.forgetConnection(connection);
    },
  };
}
