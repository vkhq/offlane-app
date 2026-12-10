// Files given to the app by macOS: dropped on its Dock icon, or opened with
// it from Finder. They come one at a time, and may come before the app is
// ready, so they are gathered a moment and handed over together. No Electron
// import, so unit tests can load it.

/** How long after the last one they are handed over. */
export const GATHER_MS = 200;

/** The most taken: as many as the launcher holds. */
const MAX_FILES = 1000;

export class OpenedFiles {
  private files: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private give: ((files: string[]) => void) | null = null;

  /** One has come. */
  add(file: string): void {
    if (this.files.length < MAX_FILES && !this.files.includes(file)) {
      this.files.push(file);
    }
    this.wait();
  }

  /** Whether any have come that weren't handed over yet. */
  pending(): boolean {
    return this.files.length > 0;
  }

  /** The app is ready: what came is handed over, and what comes from now. */
  ready(give: (files: string[]) => void): void {
    this.give = give;
    if (this.files.length > 0) this.wait();
  }

  private wait(): void {
    if (!this.give) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      const files = this.files;
      this.files = [];
      this.give?.(files);
    }, GATHER_MS);
  }
}
