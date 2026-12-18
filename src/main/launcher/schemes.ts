// The person's colour schemes, in main. The core keeps them and makes every
// change; this is main's one way to them, so Settings, a link and the
// launcher's page all see the same list: each change is passed to the core,
// and what the core then says is held here, to draw the launcher by.
// Schemes the app kept in a file of its own, before the core kept them, are
// moved into the core once, and the file goes.
//
// No Electron values: the core's methods and whether macOS is dark are
// passed in, so unit tests load this as it is.
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  rmSync,
} from 'node:fs';

import {
  isAppearance,
  isSchemeId,
  type Scheme,
  type SchemeMode,
  schemeBodyOf,
} from 'offlane-core/shared/launcher/scheme';
import {
  modeOf,
  schemeInUse,
  schemeStateOf,
  schemeWithId,
  type SchemesView,
} from 'offlane-core/shared/launcher/schemeList';
import {
  type DrawnScheme,
  overLightDesk,
} from '../../shared/launcher/darkGlass';
import {
  FIRST_VIEW,
  schemeSavedOf,
  schemesToMove,
  schemesViewOf,
  stateOfView,
  switchAfterMove,
} from '../../shared/launcher/schemeList';

/** The file, in the app's own folder, the app kept the schemes in before
 *  the core kept them. */
export const SCHEMES_FILE = 'launcher-schemes.json';

/** The longest the old file is read: every scheme that was kept, several
 *  times over. */
const MAX_FILE_BYTES = 512 * 1024;

/**
 * What the app's old file holds, unread; null when there is none, or it is
 * a link, too long or not JSON.
 */
export function readOldSchemes(file: string): unknown {
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const { size } = fstatSync(fd);
    if (size > MAX_FILE_BYTES) return null;
    const buffer = Buffer.alloc(size);
    const read = readSync(fd, buffer, 0, size, 0);
    return JSON.parse(buffer.subarray(0, read).toString('utf8')) as unknown;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Removes the app's old file, and the copy a write cut short may have
 *  left beside it. */
export function forgetOldSchemes(file: string): void {
  rmSync(file, { force: true });
  rmSync(`${file}.new`, { force: true });
}

/**
 * The text of a file the person chose, which may be anything: refused, for
 * whatever isn't a plain file or is longer than `most` bytes, before any of
 * it is read.
 */
export function readTextUpTo(file: string, most: number): string {
  const fd = openSync(file, constants.O_RDONLY);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > most) {
      throw new Error('Not a file of that size.');
    }
    const buffer = Buffer.alloc(stat.size);
    const read = readSync(fd, buffer, 0, stat.size, 0);
    return buffer.subarray(0, read).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

/** Said when the core answers something that isn't what was asked for. */
const NOT_UNDERSTOOD = 'The colour schemes couldn’t be changed. Try again.';

export interface SchemesDeps {
  /** Calls one of the core's methods, as the app. */
  call: (method: string, params?: unknown) => Promise<unknown>;
  /** Whether macOS is in its dark appearance now. */
  systemDark: () => boolean;
  /** The appearance the launcher's windows were made in, once they have
   *  been: their glass keeps it until they are next made. */
  material?: () => SchemeMode | undefined;
  /** The schemes the app kept itself, before the core kept them: read
   *  (null for none), and forgotten once they are in the core. */
  old?: { read: () => unknown; forget: () => void };
  log?: (line: string) => void;
}

/**
 * The schemes as the core last said them, and main's way to change them.
 * A change is the core's to make: if it refuses, or can't be reached, the
 * change fails and nothing here changed. Changes run one after another.
 */
export class Schemes {
  private current: SchemesView = FIRST_VIEW;
  private last: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private readonly log: (line: string) => void;

  constructor(private readonly deps: SchemesDeps) {
    this.log = deps.log ?? ((line) => console.error(`[schemes] ${line}`));
  }

  /** Moves the app's old schemes into the core, if there are any, and
   *  asks the core for the list. Until then, and if that fails, it is as a
   *  new install has it. Called as the app starts and each time the core
   *  is reached again. Never rejects. */
  refresh(): Promise<void> {
    return this.queued(async () => {
      try {
        await this.moveOld();
      } catch (error) {
        this.log(
          `The app’s own schemes couldn’t be moved yet: ${messageOf(error)}`,
        );
      }
      try {
        this.take(await this.deps.call('launcher.schemes.list'));
      } catch (error) {
        this.log(`The schemes couldn’t be asked for: ${messageOf(error)}`);
      }
    }).catch(() => undefined);
  }

  /** The list as the core last said it. */
  view(): SchemesView {
    return this.current;
  }

  /** The list, asked of the core afresh: something other than this app
   *  (the native launcher) may have changed it. */
  list(): Promise<SchemesView> {
    return this.queued(async () =>
      this.take(await this.deps.call('launcher.schemes.list')),
    );
  }

  /** What the launcher is drawn by now, and whether it is a dark set while
   *  macOS is light, which the page draws with a stronger tint as its glass
   *  is lighter then (see overLightDesk). */
  inUse(): DrawnScheme {
    const systemDark = this.deps.systemDark();
    return overLightDesk(
      schemeInUse(
        stateOfView(this.current),
        systemDark,
        this.deps.material?.(),
      ),
      systemDark,
    );
  }

  /** Which set is in use now, whatever the windows' glass is. */
  mode(): SchemeMode {
    return modeOf(this.current.appearance, this.deps.systemDark());
  }

  /** The scheme with this id. Throws for one there isn't. */
  scheme(id: unknown): Scheme {
    const found =
      typeof id === 'string'
        ? schemeWithId(stateOfView(this.current), id)
        : undefined;
    if (!found) throw new Error('There is no such colour scheme.');
    return found;
  }

  async choose(id: unknown): Promise<SchemesView> {
    return this.change('launcher.schemes.switch', { id: idOf(id) });
  }

  async setAppearance(appearance: unknown): Promise<SchemesView> {
    if (!isAppearance(appearance)) throw new Error('Invalid appearance.');
    return this.change('launcher.schemes.switch', { appearance });
  }

  /** Adds a scheme a page gave: untrusted, so refused here when it isn't
   *  a scheme at all, and only what a scheme holds is passed on; whether
   *  its text can be read is the core's to say. Answers the list and the id
   *  the core gave it. */
  async add(raw: unknown): Promise<{ view: SchemesView; id: string }> {
    return this.saved('launcher.schemes.save', { scheme: schemeBodyOf(raw) });
  }

  async changeScheme(id: unknown, raw: unknown): Promise<SchemesView> {
    const { view } = await this.saved('launcher.schemes.save', {
      id: idOf(id),
      scheme: schemeBodyOf(raw),
    });
    return view;
  }

  async remove(id: unknown): Promise<SchemesView> {
    return this.change('launcher.schemes.delete', { id: idOf(id) });
  }

  /** Adds the scheme a file's text holds, read by the core. */
  importText(text: string): Promise<{ view: SchemesView; id: string }> {
    return this.saved('launcher.schemes.import', { text });
  }

  /** Adds the scheme an "offlane://scheme/…" link packs, read by the
   *  core. Never put in use. */
  importLink(link: string): Promise<{ view: SchemesView; id: string }> {
    return this.saved('launcher.schemes.import', { link });
  }

  /** The core told of a change, made here or elsewhere. Anything that
   *  isn't a list is left unheard. */
  heard(data: unknown): void {
    const view = schemesViewOf(data);
    if (!view) {
      this.log('The core told of schemes that couldn’t be read.');
      return;
    }
    this.current = view;
    this.tell();
  }

  /** macOS went dark or light: what the launcher is drawn by may have
   *  changed with it, the set for a launcher that follows macOS, and the
   *  tint of one set to Dark. Only a launcher set to Light stays as it is. */
  systemChanged(): void {
    if (this.current.appearance !== 'light') this.tell();
  }

  /** Calls `listener` after every change. Returns an unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Gives the core the schemes the app kept itself, puts in use the one
   * that was, and then forgets the file. One the core refuses (while it
   * can still be reached) can never be moved, and is left out; if the core
   * can't be reached, the file stays to be moved next time.
   */
  private async moveOld(): Promise<void> {
    const { old } = this.deps;
    if (!old) return;
    const raw = old.read();
    // No file, or one that can't be read (damaged, a link): there is
    // nothing to move, and nothing of it is left behind.
    if (raw === null) {
      old.forget();
      return;
    }
    const kept = schemeStateOf(raw);
    const before = this.viewFrom(await this.deps.call('launcher.schemes.list'));
    const moving = schemesToMove(kept, before);
    for (const scheme of moving) {
      try {
        await this.deps.call('launcher.schemes.save', { scheme });
      } catch (error) {
        // Whether the core refused it, or went: asked again, a core that
        // went fails this too, and the file is kept.
        this.viewFrom(await this.deps.call('launcher.schemes.list'));
        this.log(`A scheme was left out: ${messageOf(error)}`);
      }
    }
    const after = this.viewFrom(await this.deps.call('launcher.schemes.list'));
    const to = switchAfterMove(kept, before, after);
    if (to) await this.deps.call('launcher.schemes.switch', to);
    const left = kept.custom.length - moving.length;
    this.log(
      `The app’s own schemes are in the core now: ${moving.length} moved${
        left > 0 ? `, ${left} it had already or had no room for` : ''
      }.`,
    );
    old.forget();
  }

  /** A change the core answers with the list. */
  private change(method: string, params: unknown): Promise<SchemesView> {
    return this.queued(async () =>
      this.take(await this.deps.call(method, params)),
    );
  }

  /** A change the core answers with the list and a scheme's id. */
  private saved(
    method: string,
    params: unknown,
  ): Promise<{ view: SchemesView; id: string }> {
    return this.queued(async () => {
      const saved = schemeSavedOf(await this.deps.call(method, params));
      if (!saved) throw new Error(NOT_UNDERSTOOD);
      this.current = saved.view;
      this.tell();
      return saved;
    });
  }

  /** Holds the list the core answered, and tells of it. */
  private take(answer: unknown): SchemesView {
    this.current = this.viewFrom(answer);
    this.tell();
    return this.current;
  }

  private viewFrom(answer: unknown): SchemesView {
    const view = schemesViewOf(answer);
    if (!view) throw new Error(NOT_UNDERSTOOD);
    return view;
  }

  /** Runs `work` after whatever was asked before it, failed or not. */
  private queued<T>(work: () => Promise<T>): Promise<T> {
    const run = this.last.then(work, work);
    // The next one waits on this, whichever way it ends.
    this.last = run.catch(() => undefined);
    return run;
  }

  private tell(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        console.error('[schemes] a listener failed:', error);
      }
    }
  }
}

/** A scheme's id from a page, refused before the core is asked when it
 *  can't be one. */
function idOf(raw: unknown): string {
  if (!isSchemeId(raw)) throw new Error('There is no such colour scheme.');
  return raw;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
