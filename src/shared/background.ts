// Settings › Background: Offlane's background part, the core, as the main
// window's page and the app's main speak of it. The core says what it is
// doing (`core.status`) and restarts when asked (`core.restart`); main asks
// it on the app's own connection and hands the page only what Settings
// shows: words and numbers, never a path, a process id or a key. Stop is
// Quit Offlane, which main asks and carries out.
//
// No Electron, Node or React here: both sides load it.
import type { EngineDownload } from 'offlane-core/shared/engineDownloads';
import { downloadPercent } from 'offlane-core/shared/engineDownloads';
import { ENGINES } from 'offlane-core/shared/engines';
import type { OpenAtLogin } from 'offlane-core/shared/launcher/types';
import type { ToolkitStatus } from 'offlane-core/shared/toolkits';

export const BACKGROUND_IPC = {
  status: 'background:status',
  stop: 'background:stop',
  restart: 'background:restart',
  startAtLogin: 'background:start-at-login',
  setStartAtLogin: 'background:set-start-at-login',
  openLoginItems: 'background:open-login-items',
} as const;

/** How many started something, by who started it: "You", or an AI app's
 *  name. */
export type ByCount = { by: string; count: number };

/** Offlane's background part, as Settings › Background shows it. */
export type BackgroundView =
  /** The core runs inside the app in this build, and stops with it. */
  | { where: 'in-app' }
  /** The core can't be reached just now. */
  | { where: 'away' }
  | {
      where: 'own';
      version: string;
      /** When it started, in milliseconds since 1970. */
      since: number;
      /** Its memory, in bytes. */
      memory: number;
      /** Tool jobs queued or running, by who started them. */
      jobs: ByCount[];
      /** Downloads of links under way. */
      downloads: number;
      /** Toolkit and engine downloads under way: "Whisper Small: 40%". */
      installs: string[];
      /** AI apps connected now. */
      apps: ByCount[];
      /** What else it is doing: "Clipboard history: on". */
      doing: string[];
      startedAtLogin: boolean;
      /** Started at login, it couldn't open the app. */
      appOpenFailed: boolean;
    };

/** A running job a Stop or Restart would stop. */
export type StoppedJob = { tool: string; input: string; by: string };

/** What Restart did: done, or refused until asked again with force,
 *  saying what would be stopped. */
export type BackgroundAnswer =
  | { done: true }
  | { done: false; message: string; jobs: StoppedJob[] };

/** `window.background`: Settings › Background. */
export interface BackgroundApi {
  status(): Promise<BackgroundView>;
  /** Quit Offlane: the core, the launcher and the app, asked first in a
   *  dialog while work is under way. True once they are going; false when
   *  the person chose Cancel. */
  stop(): Promise<boolean>;
  /** Restarts the core. Without `force`, refused while jobs run. */
  restart(force: boolean): Promise<BackgroundAnswer>;
  /** Whether Offlane starts at login; null in development, where it
   *  can't. The launcher's Open at Login is the same setting. */
  startAtLogin(): Promise<OpenAtLogin | null>;
  /** Turns starting at login on or off, answering how it then stands. */
  setStartAtLogin(on: boolean): Promise<OpenAtLogin | null>;
  /** Opens System Settings › General › Login Items. */
  openLoginItems(): Promise<void>;
}

/** The longest name or line passed on; the core's own are far shorter. */
const MAX_TEXT = 200;
/** The most entries of any list passed on. */
const MAX_ITEMS = 64;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): string | null =>
  typeof value === 'string' ? value.slice(0, MAX_TEXT) : null;

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value.slice(0, MAX_ITEMS) : [];

/** Who a principal is, as the person reads it: "You" for the app (and the
 *  launcher, which is the person too), an AI app by its name. */
export function byName(principal: unknown): string | null {
  if (!isRecord(principal)) return null;
  if (principal.kind === 'app' || principal.kind === 'launcher') return 'You';
  if (principal.kind === 'grant') return text(principal.name) || 'An AI app';
  return null;
}

/** Counts by who: those of the same name together, the person first. */
function byCounts(raw: unknown, only?: (kind: unknown) => boolean): ByCount[] {
  const counts: ByCount[] = [];
  for (const entry of list(raw)) {
    if (!isRecord(entry) || !isRecord(entry.principal)) continue;
    if (only && !only(entry.principal.kind)) continue;
    const by = byName(entry.principal);
    const n = count(entry.count);
    if (by === null || n === 0) continue;
    const found = counts.find((one) => one.by === by);
    if (found) found.count += n;
    else counts.push({ by, count: n });
  }
  return counts.sort((a, b) =>
    a.by === 'You' ? -1 : b.by === 'You' ? 1 : a.by.localeCompare(b.by),
  );
}

/**
 * The core's `core.status`, as Settings shows it, with the toolkit and
 * engine downloads under way. What isn't the shape it should be is left
 * out or counted as none, so a damaged answer shows less, never more.
 */
export function backgroundViewOf(
  status: unknown,
  installs: readonly string[],
): BackgroundView {
  if (!isRecord(status)) return { where: 'away' };
  const launcher = isRecord(status.launcher) ? status.launcher : {};
  return {
    where: 'own',
    version: text(status.version) ?? '',
    since: count(status.since),
    memory: count(status.memory),
    jobs: byCounts(status.jobs),
    downloads: count(status.downloads),
    installs: installs.slice(0, MAX_ITEMS),
    // Only AI apps: the app's own connections are this window.
    apps: byCounts(status.connections, (kind) => kind === 'grant'),
    doing: list(launcher.lines).flatMap((line) => text(line) ?? []),
    startedAtLogin: status.startedAtLogin === true,
    appOpenFailed: status.appOpenFailed === true,
  };
}

/** The core's answer to `core.restart`, as Settings reads it.
 *  Anything but a refusal it can read counts as done. */
export function backgroundAnswerOf(raw: unknown): BackgroundAnswer {
  if (!isRecord(raw) || raw.stopping !== false) return { done: true };
  return {
    done: false,
    message: text(raw.message) ?? '',
    jobs: list(raw.jobs).flatMap((job) =>
      isRecord(job)
        ? [
            {
              tool: text(job.tool) ?? '',
              input: text(job.input) ?? '',
              by: byName(job.by) ?? '',
            },
          ]
        : [],
    ),
  };
}

/** "Media Toolkit: 40%", or the name alone while it can't tell. */
const progressLine = (name: string, percent: number | null) =>
  percent === null ? name : `${name}: ${Math.floor(percent)}%`;

/** An engine download's name: "Whisper", or "Tesseract, French" for one
 *  of its languages. */
function engineDownloadName(key: string): string | null {
  const [id, code] = key.split('/');
  const engine = ENGINES.find((one) => one.id === id);
  if (!engine) return null;
  if (!code) return engine.name;
  let language = code;
  try {
    language =
      new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    // Not a language code Intl knows: the code itself.
  }
  return `${engine.name}, ${language}`;
}

/** The toolkit and engine downloads under way, a line each, as the menu
 *  bar's menu says them. */
export function installLines(
  toolkits: readonly Pick<ToolkitStatus, 'name' | 'install'>[],
  engines: Readonly<Record<string, EngineDownload>>,
): string[] {
  const lines: string[] = [];
  for (const kit of toolkits) {
    const name = `${kit.name} Toolkit`;
    const { install } = kit;
    if (install.state === 'downloading') {
      const { received, total } = install;
      lines.push(progressLine(name, total ? (received / total) * 100 : null));
    } else if (install.state !== 'idle' && install.state !== 'error') {
      lines.push(`${name}: checking`);
    }
  }
  for (const [key, download] of Object.entries(engines)) {
    const name = engineDownloadName(key);
    if (!name || download.state === 'error') continue;
    lines.push(
      download.state === 'checking'
        ? `${name}: checking`
        : progressLine(name, downloadPercent(download)),
    );
  }
  return lines;
}

/** "2 jobs", "1 job". */
export const jobsWords = (n: number) => (n === 1 ? '1 job' : `${n} jobs`);

/** Memory as the person reads it: "250 MB", "1.2 GB". */
export function memoryWords(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${Math.max(1, Math.round(mb))} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}
