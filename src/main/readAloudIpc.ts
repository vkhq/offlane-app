// Read Aloud for a run's text result, from its card in the main window.
// The page names the result by its run's id and its place, and never sends
// text: main reads the text as it does to show it (the core gives a run's
// text only to a page that may read it), and gives the core only its words
// to read, a transcript's without their times. Which voice reads, and
// refusing a language no voice here speaks, are the core's. No Electron
// value is imported, so unit tests drive it with fakes.
import type { OutputText } from 'offlane-core/shared/textResult';
import {
  FIRST_PART,
  READ_ALOUD_IPC,
  wordsToRead,
} from '../shared/launcher/reading';

/** The page an invoke came from, by its window's number. */
type Page = { id: number };

export interface ReadAloudDeps {
  /** The main window's page, by its number; null while there is none. */
  mainPage: () => number | null;
  /** Calls a method as the app for the page that asked; throws its error. */
  call: (page: Page, method: string, params: unknown) => Promise<unknown>;
}

type HandleFrom = (
  channel: string,
  fn: (page: Page, id: unknown, index: unknown) => unknown,
) => void;

const isOutputText = (value: unknown): value is OutputText =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as OutputText).text === 'string' &&
  typeof (value as OutputText).kind === 'string';

export function registerReadAloud(
  handleFrom: HandleFrom,
  deps: ReadAloudDeps,
): void {
  handleFrom(READ_ALOUD_IPC.result, async (page, id, index) => {
    // Only the main window's page shows a run's text, so only it may have
    // one read.
    if (deps.mainPage() !== page.id) throw new Error('Forbidden');
    // The core checks the id and the place, as it does for the card.
    const output = await deps.call(page, 'jobs.outputText', { id, index });
    if (!isOutputText(output)) {
      throw new Error('That result is no longer there.');
    }
    const { text, cut } = wordsToRead(output);
    const answer = await deps.call(page, 'launcher.readAloud', { text });
    const note =
      typeof answer === 'object' &&
      answer !== null &&
      typeof (answer as { note?: unknown }).note === 'string'
        ? (answer as { note: string }).note
        : null;
    // Cut here to what is read at once, so the core reads it whole and
    // says nothing of it: the person is told here instead.
    return { note: note ?? (cut ? FIRST_PART : null) };
  });
}
