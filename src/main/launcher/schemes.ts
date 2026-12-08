// The person's colour schemes, in main: the one owner of what is kept, so
// Settings, a link and the launcher's page all see the same list. Where it
// is kept is behind `SchemeStore`, a file of the app's own for now, so that
// can change without anything here or in the pages changing.
//
// No Electron values: what needs Electron (whether macOS is dark) is passed
// in, so unit tests load this as it is.
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  renameSync,
  writeFileSync,
} from 'node:fs';

import type { Scheme, SchemeMode } from '../../shared/launcher/scheme';
import {
  DEFAULT_SCHEME_STATE,
  modeOf,
  type SchemeInUse,
  schemeInUse,
  type SchemeState,
  schemeStateOf,
  schemesView,
  type SchemesView,
  schemeWithId,
  withAdded,
  withAppearance,
  withChanged,
  withChosen,
  withRemoved,
} from '../../shared/launcher/schemeList';

/**
 * Where the schemes are kept. `load` gives whatever was kept, unread (null
 * for nothing yet); `save` keeps a state whole, and rejects when it can't.
 */
export interface SchemeStore {
  load(): Promise<unknown>;
  save(state: SchemeState): Promise<void>;
}

/** The file, in the app's own folder, the schemes are kept in. */
export const SCHEMES_FILE = 'launcher-schemes.json';

/** The longest the file is read: every scheme that is kept, several times
 *  over. */
const MAX_FILE_BYTES = 512 * 1024;

/**
 * A store that is one JSON file, readable by the person alone. A file that
 * is a link, too long or not JSON reads as nothing kept. It is written
 * beside itself and moved into place, so a write cut short leaves the one
 * before it.
 */
export function fileSchemeStore(file: string): SchemeStore {
  return {
    load: async () => {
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
    },
    save: async (state) => {
      const beside = `${file}.new`;
      writeFileSync(beside, `${JSON.stringify(state, null, 2)}\n`, {
        mode: 0o600,
        flag: 'w',
      });
      renameSync(beside, file);
    },
  };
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

export interface SchemesDeps {
  store: SchemeStore;
  /** Whether macOS is in its dark appearance now. */
  systemDark: () => boolean;
  /** The appearance the launcher's windows were made in, once they have
   *  been: their glass keeps it until they are next made. */
  material?: () => SchemeMode | undefined;
  /** An id for a new scheme; one of its own making by default. */
  newId?: () => string;
}

/**
 * The schemes, held in memory and kept through the store. A change is kept
 * before it is seen: if it can't be kept, it fails, and nothing changed.
 * Changes run one after another, each from where the last one left things.
 */
export class Schemes {
  private state: SchemeState = DEFAULT_SCHEME_STATE;
  private last: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private readonly newId: () => string;

  constructor(private readonly deps: SchemesDeps) {
    this.newId =
      deps.newId ?? (() => `custom-${randomUUID().replaceAll('-', '')}`);
  }

  /** Reads what was kept. Until then, and if that fails, it is as a new
   *  install has it. Never rejects. */
  start(): Promise<void> {
    return this.queued(async () => {
      try {
        this.state = schemeStateOf(await this.deps.store.load());
      } catch (error) {
        console.error('[schemes] couldn’t be read:', error);
      }
      this.tell();
    }).catch(() => undefined);
  }

  /** The list, as Settings shows it. */
  view(): SchemesView {
    return schemesView(this.state);
  }

  /** What the launcher is drawn by now. */
  inUse(): SchemeInUse {
    return schemeInUse(
      this.state,
      this.deps.systemDark(),
      this.deps.material?.(),
    );
  }

  /** Which set is in use now, whatever the windows' glass is. */
  mode(): SchemeMode {
    return modeOf(this.state.appearance, this.deps.systemDark());
  }

  /** The scheme with this id. Throws for one there isn't. */
  scheme(id: unknown): Scheme {
    const found =
      typeof id === 'string' ? schemeWithId(this.state, id) : undefined;
    if (!found) throw new Error('There is no such colour scheme.');
    return found;
  }

  choose(id: unknown): Promise<SchemesView> {
    return this.change((state) => withChosen(state, id));
  }

  setAppearance(appearance: unknown): Promise<SchemesView> {
    return this.change((state) => withAppearance(state, appearance));
  }

  /** Adds a scheme, from a page, a file or a link: untrusted, and checked
   *  whole. Answers the list and the id the scheme was given. */
  async add(raw: unknown): Promise<{ view: SchemesView; id: string }> {
    const id = this.newId();
    return {
      view: await this.change((state) => withAdded(state, raw, id)),
      id,
    };
  }

  changeScheme(id: unknown, raw: unknown): Promise<SchemesView> {
    return this.change((state) => withChanged(state, id, raw));
  }

  remove(id: unknown): Promise<SchemesView> {
    return this.change((state) => withRemoved(state, id));
  }

  /** macOS went dark or light: what the launcher is drawn by may have
   *  changed with it. */
  systemChanged(): void {
    if (this.state.appearance === 'system') this.tell();
  }

  /** Calls `listener` after every change. Returns an unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private change(
    next: (state: SchemeState) => SchemeState,
  ): Promise<SchemesView> {
    return this.queued(async () => {
      const state = next(this.state);
      await this.deps.store.save(state);
      this.state = state;
      this.tell();
      return schemesView(state);
    });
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
