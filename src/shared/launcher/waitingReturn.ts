// ↵ in the launcher's search field, when the rows it would run from are
// not yet those for the text: the text typed with files held is still
// being read as settings, or text reached the field without the page
// hearing of it as typing (set through accessibility, by VoiceOver,
// dictation or another app). ↵ on the rows drawn before would then run
// something other than what the person typed for: in the empty launcher,
// its starting row. So ↵ waits for the rows for the field's text, and is
// done once they are drawn. No Electron, Node or React imports, so the page
// and the unit tests load it.

/** What ↵ does at once: runs the row selected now, or waits for the rows
 *  for the text in the field. */
export type ReturnNow = 'run' | 'wait';

/** The ↵ waited for: which text its rows are for, and whether ⌘ was held. */
interface Waiting {
  text: string;
  meta: boolean;
}

export class WaitingReturn {
  #waiting: Waiting | null = null;

  /**
   * ↵ pressed with `field` in the search field and the rows drawn for
   * `listed`. The same text: run now. Otherwise it waits, and the page
   * takes the field's text as typed, so that its rows are drawn.
   */
  press(field: string, listed: string, meta: boolean): ReturnNow {
    if (field === listed) return 'run';
    this.#waiting = { text: field, meta };
    return 'wait';
  }

  /** ↵ pressed while `text`, typed with files held, is still being read
   *  as settings: done once it has been. */
  wait(text: string, meta: boolean): void {
    this.#waiting = { text, meta };
  }

  /**
   * The rows are drawn for `listed`, and what was typed is still being
   * read as settings (`reading`) or not. The ↵ waited for, to be done now
   * on the row selected among them, with whether ⌘ was held; or null
   * while the rows drawn are for other text, as they are until the text
   * taken from the field is drawn.
   */
  drawn(listed: string, reading: boolean): { meta: boolean } | null {
    const waiting = this.#waiting;
    if (!waiting || reading) return null;
    if (waiting.text !== listed) return null;
    this.#waiting = null;
    return { meta: waiting.meta };
  }

  /** Something else was typed, or the panel hid: nothing waits. */
  cancel(): void {
    this.#waiting = null;
  }
}
