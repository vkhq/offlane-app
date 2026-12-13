// Cut by Words' page asks for the words of the file it shows, a page of them
// at a time (the core's `media.words`), and may ask for a file with none
// kept to be heard, which takes a while: so each call carries a ticket the
// page made, and the call with that ticket can be stopped, by Cancel. A
// page stops only its own calls; the core stops hearing once no one waits
// for it.
//
// Kept apart from ipc.ts, which needs Electron, so tests can drive it.
import { CUT_WORDS_IPC, type WordsPage } from '../../shared/cutWords';
import { callForPage, type MethodTable } from '../ipc/adapter';
import { editorFile } from './playing';

/** The page a call came from, by its window's number. */
type Page = { id: number };

export type CutWordsDeps = {
  /** Registers a handler for a page's channel, told which page asked (see
   *  screenHandlers in ipc/adapter.ts). */
  handleFrom: <A extends unknown[], R>(
    channel: string,
    fn: (page: Page, ...args: A) => R | Promise<R>,
  ) => void;
  registry: MethodTable;
};

/** Where a page's words start, as it names it: a word's place. */
const placeOf = (from: unknown): number => {
  if (!Number.isSafeInteger(from) || (from as number) < 0) {
    throw new Error('Invalid request');
  }
  return from as number;
};

/** What a page names one of its calls by, so it can stop that one: the
 *  main window shows many tabs, each its own. */
const ticketOf = (ticket: unknown): string => {
  if (typeof ticket !== 'string' || !/^[\w-]{1,64}$/.test(ticket)) {
    throw new Error('Invalid request');
  }
  return ticket;
};

export function registerCutWords(deps: CutWordsDeps): void {
  const { handleFrom, registry } = deps;
  /** The calls under way, by their page's number and their ticket. */
  const asking = new Map<string, AbortController>();
  const keyOf = (page: Page, ticket: string) => `${page.id}:${ticket}`;

  handleFrom(
    CUT_WORDS_IPC.words,
    async (
      page,
      ref: unknown,
      from: unknown,
      hear: unknown,
      ticket: unknown,
    ) => {
      const params = {
        media: editorFile(ref),
        from: placeOf(from),
        hear: hear === true,
      };
      const key = keyOf(page, ticketOf(ticket));
      // A ticket names one call at a time: asking again with it stops the
      // one before.
      asking.get(key)?.abort();
      const stop = new AbortController();
      asking.set(key, stop);
      try {
        return await callForPage<WordsPage | null>(
          registry,
          page,
          'media.words',
          params,
          stop.signal,
        );
      } finally {
        if (asking.get(key) === stop) asking.delete(key);
      }
    },
  );

  handleFrom(CUT_WORDS_IPC.stop, (page, ticket: unknown) => {
    const key = keyOf(page, ticketOf(ticket));
    asking.get(key)?.abort();
    asking.delete(key);
  });
}
