// What was copied, kept in the launcher's encrypted database (../../db.ts):
// each copy's content sealed, its kind and times plain, and a picture's full
// image in a sealed blob beside its thumbnail. Copying the same thing again
// moves it to the top instead of keeping it twice. No Electron import, so
// unit tests can load it.
import {
  type ClipKind,
  MAX_CLIP_BYTES,
  MAX_CLIPS,
} from '../../../../shared/launcher/clipboard';
import { access } from 'node:fs/promises';
import path from 'node:path';

import {
  DB_FILE,
  eraseLauncherDb,
  type KeySealer,
  type LauncherDb,
  openLauncherDb,
  type SearchIndex,
  openSearchIndex,
} from '../../db';

const DAY = 86_400_000;

/** How much of a text is searched: its start, which is what is seen. */
const INDEXED = 20_000;

/** Whether clipboard history can be used, and if not, why. */
export type HistoryStatus =
  | { state: 'closed' }
  | { state: 'open' }
  | { state: 'failed'; message: string };

/** A copy as kept. Its text (or thumbnail) is decrypted only when asked. */
export interface ClipRow {
  id: number;
  kind: ClipKind;
  /** When it was first copied. */
  created: number;
  /** When it was last copied, or copied back: what it is ordered by. */
  lastUsed: number;
  pinned: boolean;
  /** Bytes: of its text, or of its image. */
  size: number;
  /** A picture's. */
  width: number | null;
  height: number | null;
  /** The app it was last copied in, if that could be told. */
  app: string | null;
}

/** A picture, with the thumbnail made of it. */
export interface CopiedImage {
  png: Buffer;
  width: number;
  height: number;
  thumbnail: Buffer;
}

type Row = {
  id: number;
  kind: string;
  created: number;
  last_used: number;
  pinned: number;
  size: number;
  width: number | null;
  height: number | null;
  source_app: string | null;
};

const COLUMNS =
  'id, kind, created, last_used, pinned, size, width, height, source_app' as const;

const rowOf = (row: Row): ClipRow => ({
  id: row.id,
  kind: row.kind as ClipKind,
  created: row.created,
  lastUsed: row.last_used,
  pinned: row.pinned === 1,
  size: row.size,
  width: row.width,
  height: row.height,
  app: row.source_app,
});

export interface HistoryDeps {
  /** The launcher's folder, where the database is. */
  dir: string;
  /** Wraps the database's keys: safeStorage, in the app. */
  sealer: KeySealer;
  now?: () => number;
  /** The most kept, and the most space, pinned ones aside; for tests. */
  limits?: { clips: number; bytes: number };
}

export class ClipHistory {
  private db: LauncherDb | null = null;
  private index: SearchIndex | null = null;
  private status: HistoryStatus = { state: 'closed' };
  /** Opening under way, so two callers share it. */
  private opening: Promise<boolean> | null = null;

  constructor(private readonly deps: HistoryDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** Whether it is open, or why it couldn't be. */
  state(): HistoryStatus {
    return this.status;
  }

  /** Opens it, if it isn't; whether it is open. A database that can't be
   *  read is left as it is, and its problem kept for Settings to show. */
  open(): Promise<boolean> {
    if (this.db) return Promise.resolve(true);
    this.opening ??= this.openNow().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async openNow(): Promise<boolean> {
    const opened = await openLauncherDb(this.deps.dir, this.deps.sealer);
    if (!opened.ok) {
      this.status = { state: 'failed', message: opened.message };
      return false;
    }
    const { db } = opened;
    try {
      this.index = openSearchIndex(this.texts(db));
    } catch (error) {
      console.error('[launcher] Clipboard history couldn’t be read:', error);
      db.close();
      this.status = {
        state: 'failed',
        message:
          'Clipboard history couldn’t be decrypted. It may be damaged, or its key replaced.',
      };
      return false;
    }
    this.db = db;
    this.status = { state: 'open' };
    await this.removeOrphans(db);
    return true;
  }

  /** Every text kept, decrypted, for the search index. */
  private *texts(db: LauncherDb): Generator<{ id: number; text: string }> {
    const rows = db.sql
      .prepare("SELECT id, body FROM clip WHERE kind != 'image'")
      .iterate() as Iterable<{ id: number; body: Uint8Array }>;
    for (const { id, body } of rows) {
      yield { id, text: db.unseal(body).toString().slice(0, INDEXED) };
    }
  }

  /** Blobs no row refers to: written just before a crash, or whose row was
   *  deleted just before one. */
  private async removeOrphans(db: LauncherDb): Promise<void> {
    const used = new Set(
      (
        db.sql
          .prepare('SELECT blob FROM clip WHERE blob IS NOT NULL')
          .all() as { blob: string }[]
      ).map(({ blob }) => blob),
    );
    for (const name of await db.blobFiles()) {
      if (!used.has(name)) await db.removeBlobFile(name);
    }
  }

  /** Whether there is a database, open or not. */
  async exists(): Promise<boolean> {
    if (this.db) return true;
    return access(path.join(this.deps.dir, DB_FILE)).then(
      () => true,
      () => false,
    );
  }

  close(): void {
    this.index?.close();
    this.index = null;
    this.db?.close();
    this.db = null;
    if (this.status.state === 'open') this.status = { state: 'closed' };
  }

  /** Deletes everything kept, its keys too, and starts afresh: for a
   *  database that can't be read, and Settings › Storage. Opens again if
   *  `reopen`. */
  async erase(reopen: boolean): Promise<void> {
    await this.opening?.catch(() => false);
    this.close();
    await eraseLauncherDb(this.deps.dir);
    this.status = { state: 'closed' };
    if (reopen) await this.open();
  }

  /** The keyed hash content is known by, or null while closed. */
  mac(kind: 'text' | 'image', content: Buffer | string): string | null {
    return this.db?.mac(kind, content) ?? null;
  }

  /** Whether something with this hash is kept. */
  has(hash: string): boolean {
    return !!this.db?.sql
      .prepare('SELECT 1 FROM clip WHERE hash = ?')
      .get(hash);
  }

  /** Keeps copied text, or moves it to the top if it is kept; its id. */
  addText(
    text: string,
    kind: Exclude<ClipKind, 'image'>,
    hash: string,
    app: string | null = null,
  ): number | null {
    const db = this.db;
    if (!db) return null;
    const now = this.now();
    const id = db.transaction(() => {
      const known = this.touchHash(db, hash, now, app);
      if (known !== null) return known;
      return Number(
        db.sql
          .prepare(
            `INSERT INTO clip
               (kind, created, last_used, size, hash, body, source_app)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            kind,
            now,
            now,
            Buffer.byteLength(text),
            hash,
            db.seal(text),
            app,
          ).lastInsertRowid,
      );
    });
    this.index?.set(id, text.slice(0, INDEXED));
    this.trim();
    return id;
  }

  /** Keeps a copied picture, or moves it to the top if it is kept; its id.
   *  The image goes in a blob, written before its row. */
  async addImage(
    image: CopiedImage,
    hash: string,
    app: string | null = null,
  ): Promise<number | null> {
    const db = this.db;
    if (!db) return null;
    const known = db.transaction(() =>
      this.touchHash(db, hash, this.now(), app),
    );
    if (known !== null) return known;
    const blob = await db.writeBlob(image.png);
    // Closed meanwhile, or the same picture kept by another: the blob goes.
    if (this.db !== db || this.has(hash)) {
      await db.removeBlobs([blob]);
      return this.db === db ? this.touch(hash) : null;
    }
    const now = this.now();
    try {
      const id = Number(
        db.sql
          .prepare(
            `INSERT INTO clip
               (kind, created, last_used, size, width, height, hash, body, blob,
                source_app)
             VALUES ('image', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            now,
            now,
            image.png.length,
            image.width,
            image.height,
            hash,
            db.seal(image.thumbnail),
            blob,
            app,
          ).lastInsertRowid,
      );
      this.trim();
      return id;
    } catch (error) {
      await db.removeBlobs([blob]);
      throw error;
    }
  }

  /** Moves what has this hash to the top; its id, or null. */
  touch(hash: string): number | null {
    const db = this.db;
    return db
      ? db.transaction(() => this.touchHash(db, hash, this.now()))
      : null;
  }

  private touchHash(
    db: LauncherDb,
    hash: string,
    now: number,
    /** Where it was copied now; null when Offlane copied it back. */
    app: string | null = null,
  ): number | null {
    const row = db.sql
      .prepare('SELECT id FROM clip WHERE hash = ?')
      .get(hash) as { id: number } | undefined;
    if (!row) return null;
    db.sql
      .prepare(
        'UPDATE clip SET last_used = ?, source_app = coalesce(?, source_app) WHERE id = ?',
      )
      .run(now, app, row.id);
    return row.id;
  }

  /** One copy's row, if it is kept. */
  get(id: number): ClipRow | null {
    const row = this.db?.sql
      .prepare(`SELECT ${COLUMNS} FROM clip WHERE id = ?`)
      .get(id) as Row | undefined;
    return row ? rowOf(row) : null;
  }

  /**
   * Copies, newest first: pinned ones or the rest, of some kinds, matching
   * what was typed (by the in-memory index), at most `limit`.
   */
  list({
    pinned,
    kinds,
    text = '',
    limit,
  }: {
    pinned: boolean;
    kinds?: readonly ClipKind[];
    text?: string;
    limit: number;
  }): ClipRow[] {
    const db = this.db;
    if (!db) return [];
    const matching = this.index?.search(text) ?? null;
    // Nothing found: no row is read.
    if (matching?.size === 0) return [];
    const rows = db.sql
      .prepare(
        `SELECT ${COLUMNS} FROM clip WHERE pinned = ?
           ORDER BY last_used DESC, id DESC`,
      )
      .all(pinned ? 1 : 0) as Row[];
    const found: ClipRow[] = [];
    for (const row of rows) {
      if (found.length >= limit) break;
      if (kinds && !kinds.includes(row.kind as ClipKind)) continue;
      if (matching && !matching.has(row.id)) continue;
      found.push(rowOf(row));
    }
    return found;
  }

  /** A copy's text, or a picture's thumbnail, decrypted; null if gone. */
  body(id: number): Buffer | null {
    const db = this.db;
    const row = db?.sql.prepare('SELECT body FROM clip WHERE id = ?').get(id) as
      | { body: Uint8Array }
      | undefined;
    return db && row ? db.unseal(row.body) : null;
  }

  /** A picture's full image, decrypted; null if it isn't one. */
  async image(id: number): Promise<Buffer | null> {
    const db = this.db;
    const row = db?.sql.prepare('SELECT blob FROM clip WHERE id = ?').get(id) as
      | { blob: string | null }
      | undefined;
    return db && row?.blob ? db.readBlob(row.blob) : null;
  }

  /** The hash a copy is known by. */
  hashOf(id: number): string | null {
    const row = this.db?.sql
      .prepare('SELECT hash FROM clip WHERE id = ?')
      .get(id) as { hash: string } | undefined;
    return row?.hash ?? null;
  }

  /** Pins or unpins one; whether it is kept. Pinned, it never expires. */
  setPinned(id: number, pinned: boolean): boolean {
    const { changes } =
      this.db?.sql
        .prepare('UPDATE clip SET pinned = ? WHERE id = ?')
        .run(pinned ? 1 : 0, id) ?? {};
    return Number(changes) > 0;
  }

  /** Deletes one; whether it was kept. */
  async remove(id: number): Promise<boolean> {
    const db = this.db;
    if (!db) return false;
    const gone = await this.removeWhere(db, () =>
      db.sql.prepare('SELECT id, blob FROM clip WHERE id = ?').all(id),
    );
    return gone > 0;
  }

  /** Deletes every one, pinned ones too, and gives the space back. */
  async removeAll(): Promise<number> {
    const db = this.db;
    if (!db) return 0;
    const gone = await this.removeWhere(db, () =>
      db.sql.prepare('SELECT id, blob FROM clip').all(),
    );
    db.compact();
    return gone;
  }

  /** How many are kept. */
  count(): number {
    const row = this.db?.sql.prepare('SELECT count(*) AS n FROM clip').get() as
      | { n: number }
      | undefined;
    return row?.n ?? 0;
  }

  /**
   * Forgets what is older than `days`, then the oldest until the limits are
   * kept: 5,000 copies and 500 MB. Pinned ones never go, nor count. How many
   * went.
   */
  async sweep(days: number): Promise<number> {
    const db = this.db;
    if (!db) return 0;
    const before = this.now() - days * DAY;
    return this.removeWhere(db, () =>
      db.sql
        .prepare(`SELECT id, blob FROM clip WHERE pinned = 0 AND last_used < ?`)
        .all(before),
    ).then(async (old) => old + (await this.limit()));
  }

  /** Keeps the limits after an addition, without holding it up. */
  private trim(): void {
    this.limit().catch((error) =>
      console.error(
        '[launcher] Clipboard history couldn’t keep its limits:',
        error,
      ),
    );
  }

  /** Forgets the oldest unpinned copies beyond the limits. */
  private async limit(): Promise<number> {
    const db = this.db;
    if (!db) return 0;
    const limits = this.deps.limits ?? {
      clips: MAX_CLIPS,
      bytes: MAX_CLIP_BYTES,
    };
    return this.removeWhere(db, () => {
      // Newest first: those after the limits are reached go.
      const rows = db.sql
        .prepare(
          `SELECT id, blob, size FROM clip WHERE pinned = 0
             ORDER BY last_used DESC, id DESC`,
        )
        .all() as { id: number; blob: string | null; size: number }[];
      let bytes = 0;
      return rows.filter((row, place) => {
        bytes += row.size;
        return place >= limits.clips || bytes > limits.bytes;
      });
    });
  }

  /** Deletes the rows `pick` chooses, in one transaction, then their blobs
   *  and their text in the index. How many. */
  private async removeWhere(
    db: LauncherDb,
    pick: () => unknown[],
  ): Promise<number> {
    const gone = db.transaction(() => {
      const rows = pick() as { id: number; blob: string | null }[];
      const remove = db.sql.prepare('DELETE FROM clip WHERE id = ?');
      for (const { id } of rows) remove.run(id);
      return rows;
    });
    for (const { id } of gone) this.index?.remove(id);
    // After the rows: a blob left by a crash here is found at the next open.
    await db.removeBlobs(gone.flatMap(({ blob }) => (blob ? [blob] : [])));
    return gone.length;
  }
}
