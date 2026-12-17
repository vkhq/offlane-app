// SPDX-License-Identifier: GPL-3.0-or-later
// A show of the launcher's panel asked for while its page is still loading:
// a link to the launcher that comes just after the panel was made, as the
// app starts. Told of a show before it has loaded, the page would miss it
// and draw nothing, so the show waits for the page's `did-finish-load`.
// One waits at a time: more asks meanwhile are the same show, carried out
// once. No Electron import, so unit tests can load it.

/** What the panel's page is, as far as a show waiting for it needs. */
export interface LoadingPage {
  isLoading(): boolean;
  once(event: 'did-finish-load', listener: () => void): unknown;
}

export class LoadedShow {
  /** The wait under way, if any; a wait let go of is no longer it. */
  private waiting: object | null = null;

  /** Whether a show is waiting for a page now. */
  pending(): boolean {
    return this.waiting !== null;
  }

  /** Carries out `show` now if the page has loaded, else once it has. A
   *  show already waiting stands for this one. */
  show(page: LoadingPage, show: () => void): void {
    if (!page.isLoading()) {
      this.waiting = null;
      show();
      return;
    }
    if (this.waiting) return;
    const wait = {};
    this.waiting = wait;
    page.once('did-finish-load', () => {
      if (this.waiting !== wait) return;
      this.waiting = null;
      show();
    });
  }

  /** Lets go of the show waiting, if any, without carrying it out: the
   *  panel it was for is gone. */
  cancel(): void {
    this.waiting = null;
  }
}
