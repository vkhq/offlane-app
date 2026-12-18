// Where a run of clicks began. A double click is two presses, and the
// first may close what it was made on, such as a dialog's button, so that
// the second lands on a row beneath it, counted as the second click of a
// double click. That row didn't get the first press: the click isn't its
// own, and does nothing there. No Electron, Node or React imports, so the
// page and the unit tests load it.

/** Where the run of clicks being made now began, by what was pressed. */
export class PressStart<T> {
  private first: T | null = null;

  /** A press on `at`, counting `count`: the first of a run of clicks is
   *  where the run began. */
  down(at: T, count: number): void {
    if (count <= 1) this.first = at;
  }

  /**
   * Whether a click counting `count` is the own of what `began` says holds
   * where the run began. A single click is, and so is a press no pointer
   * made, which counts none (VoiceOver's); a second or later click is only
   * where the first press was.
   */
  owns(count: number, began: (at: T) => boolean): boolean {
    if (count < 2) return true;
    return this.first !== null && began(this.first);
  }
}
