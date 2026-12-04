// Settings › Connected Apps, for the main window's page: the AI apps the
// person let use Offlane, which the core keeps as grants. Every channel
// here asks the core's `grants.*` and `audit.list` methods as the app, and
// hands the page only what Settings shows.
//
// The page never names a path. Folders come from the system's own dialog,
// shown here; the page gets a token for each and names the folder by it,
// and only its own tokens, so a hostile page can't grant a folder the
// person never picked. A tool no AI app may ever run is refused here as
// well as by the core, and what a grant may do besides running its tools is
// decided here from its tools, never taken from the page.
//
// Electron values are passed in, so tests load this without it.
import { randomBytes } from 'node:crypto';
import path from 'node:path';

import type { IpcMain, WebContents } from 'electron';

import { exposureOf, grantable } from 'offlane-core/shared/core/exposure';
import type { GrantView, GrantWithKey } from 'offlane-core/shared/core/grants';
import {
  grantableScopes,
  grantDefaultScopes,
  type Scope,
} from 'offlane-core/shared/core/scopes';
import {
  type ActivityEntry,
  type AppKey,
  CONNECTED_APPS_IPC,
  type ConnectedApp,
  type PickedFolder,
} from '../shared/connectedApps';
import type { FileClipboard } from './clipboardFiles';
import type { PasteboardItems } from './launcher/native';
import { callForPage, type MethodTable, screenHandlers } from './ipc/adapter';

/** Folders a page may hold picked at once; the oldest go first. */
export const MOST_PICKS = 32;

/** Tools one request may name: more than Offlane has. */
const MOST_TOOLS = 200;

/** The longest text Settings copies: a setup with its key and the
 *  program's place. */
export const MOST_COPIED = 8192;

/** Things AI apps did that Settings lists. */
export const ACTIVITY_SHOWN = 50;

/** A refusal whose words the page may show as they are. */
const refuse = (message: string): never => {
  throw new Error(message);
};

/**
 * The folders each page has picked, by token. A token is good only for the
 * page it was given to, and only until the app is made with it, the page
 * goes, or the page has picked many more.
 */
export class FolderPicks {
  readonly #pages = new Map<number, Map<string, string>>();

  /** Keeps `folder` for `page`, giving the token it is named by. */
  add(page: number, folder: string): string {
    const picks = this.#pages.get(page) ?? new Map<string, string>();
    this.#pages.set(page, picks);
    const token = randomBytes(16).toString('hex');
    picks.set(token, folder);
    // A Map keeps the order things were added in, so the first is oldest.
    while (picks.size > MOST_PICKS) {
      picks.delete(picks.keys().next().value as string);
    }
    return token;
  }

  /** The folder `token` names for `page`, or null when it names none. */
  folderOf(page: number, token: unknown): string | null {
    if (typeof token !== 'string') return null;
    // A Map's keys are its own, so "constructor" or "__proto__" names
    // nothing.
    return this.#pages.get(page)?.get(token) ?? null;
  }

  /** Lets go of everything `page` picked. */
  forget(page: number): void {
    this.#pages.delete(page);
  }

  /** How many folders `page` holds picked. */
  sizeOf(page: number): number {
    return this.#pages.get(page)?.size ?? 0;
  }
}

/** A folder as the person reads it: under their home folder, from `~`. */
export function folderLabel(folder: string, home: string): string {
  const root = home.replace(/\/+$/, '');
  if (root === '' || root === '/') return folder;
  if (folder === root) return '~';
  return folder.startsWith(`${root}/`)
    ? `~${folder.slice(root.length)}`
    : folder;
}

/** A grant as Settings shows it. */
export function appOf(grant: GrantView, home: string): ConnectedApp {
  return {
    id: grant.id,
    name: grant.name,
    createdAt: grant.createdAt,
    lastUsedAt: grant.lastUsedAt,
    keyHint: grant.keyHint,
    tools: [...grant.tools],
    folders: grant.folders.map((folder) => folderLabel(folder, home)),
    outputs: grant.outputs,
    downloads: grant.scopes.includes('downloads'),
    expiresAt: grant.expiresAt,
    revokedAt: grant.revokedAt,
  };
}

/**
 * What a grant may do besides naming tools: the defaults, and whatever the
 * tools it was given need as well (Download Video needs downloads). Only
 * scopes a grant may ever hold are added.
 */
export function scopesFor(tools: readonly string[]): Scope[] {
  const wanted = new Set<Scope>(grantDefaultScopes);
  for (const tool of tools) {
    const needs = exposureOf(tool).needs;
    if (needs) wanted.add(needs);
  }
  return grantableScopes.filter((scope) => wanted.has(scope));
}

const fields = new Set(['name', 'tools', 'folders', 'outputs']);

/**
 * The grant to ask the core for, from what the page sent. The page names
 * folders by the tokens it was given; anything else, a tool no AI app may
 * run, or a field Settings doesn't send is refused. The name, the tools'
 * ids and the outputs place are checked again by the core, which decides.
 */
export function draftFrom(
  raw: unknown,
  folderOf: (token: unknown) => string | null,
): Record<string, unknown> {
  const proto =
    typeof raw === 'object' && raw !== null
      ? Object.getPrototypeOf(raw)
      : undefined;
  if (proto !== Object.prototype && proto !== null) refuse('Invalid request.');
  const given = raw as Record<string, unknown>;
  if (Object.keys(given).some((key) => !fields.has(key))) {
    refuse('Invalid request.');
  }
  const { name, tools, folders, outputs } = given;
  if (!Array.isArray(tools) || tools.length > MOST_TOOLS) {
    return refuse('Invalid request.');
  }
  for (const tool of tools as unknown[]) {
    if (typeof tool !== 'string') refuse('Invalid request.');
    if (!grantable(tool as string)) {
      refuse('An AI app can’t be given that tool.');
    }
  }
  if (!Array.isArray(folders) || folders.length > MOST_PICKS) {
    refuse('Invalid request.');
  }
  const paths = (folders as unknown[]).map(
    (token) => folderOf(token) ?? refuse('Choose that folder again.'),
  );
  return {
    name,
    scopes: scopesFor(tools as string[]),
    tools,
    folders: [...new Set(paths)],
    outputs,
  };
}

/** What `audit.list` answers, as far as Settings reads it. */
type AuditAnswer = {
  entries: {
    at: number;
    grant: string;
    method: string;
    tool: string | null;
    inputs: string[];
    moreInputs: number;
    outcome: ActivityEntry['outcome'];
  }[];
};

/** The newest things AI apps did, files named by their names alone. */
export function activityOf(
  answer: AuditAnswer,
  most = ACTIVITY_SHOWN,
): ActivityEntry[] {
  return answer.entries.slice(0, most).map((entry) => ({
    at: entry.at,
    app: entry.grant,
    method: entry.method,
    tool: entry.tool,
    files: entry.inputs.map((input) => path.basename(input)),
    moreFiles: entry.moreInputs,
    outcome: entry.outcome,
  }));
}

/**
 * The program an AI app starts to reach Offlane: beside the app's other
 * resources in a packaged app, if it is there. A development build has
 * none of its own.
 */
export function bridgeProgram(deps: {
  packaged: boolean;
  resourcesPath: string;
  exists: (file: string) => boolean;
}): string | null {
  if (!deps.packaged) return null;
  const program = path.join(deps.resourcesPath, 'offlane-mcp');
  return deps.exists(program) ? program : null;
}

/**
 * Text to put on the clipboard marked as concealed, the mark clipboard
 * histories (Offlane's own among them) take as "don't keep this", as a key
 * is in it.
 */
export function concealedItems(text: string): PasteboardItems {
  return [
    [
      ['public.utf8-plain-text', Buffer.from(text, 'utf8')],
      ['org.nspasteboard.ConcealedType', Buffer.alloc(0)],
    ],
  ];
}

/** Copies `text` concealed where that can be done, else as plain text. */
export async function copyConcealed(
  clipboard: Pick<FileClipboard, 'writeItems' | 'writeText'>,
  text: unknown,
): Promise<void> {
  if (typeof text !== 'string' || text.length > MOST_COPIED) {
    refuse('Invalid request.');
  }
  const written = clipboard.writeItems?.(concealedItems(text as string));
  if (written === null || written === undefined) {
    await clipboard.writeText(text as string);
  }
}

export type ConnectedAppsDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  appOrigin: string;
  registry: MethodTable;
  /** The person's home folder, which folders are shown from. */
  home: string;
  /** The system's folder dialog, over the page's window; null when the
   *  person picked nothing. */
  chooseFolder: (page: WebContents) => Promise<string | null>;
  /** See bridgeProgram. */
  program: () => string | null;
  clipboard: Pick<FileClipboard, 'writeItems' | 'writeText'>;
};

export function registerConnectedAppsIpc(deps: ConnectedAppsDeps) {
  const { registry, home } = deps;
  const { handleFrom } = screenHandlers(deps);
  const picks = new FolderPicks();

  const withKey = (made: GrantWithKey): AppKey => ({
    app: appOf(made.grant, home),
    key: made.key,
    program: deps.program(),
  });

  handleFrom(CONNECTED_APPS_IPC.list, async (page) =>
    (await callForPage<GrantView[]>(registry, page, 'grants.list')).map(
      (grant) => appOf(grant, home),
    ),
  );
  handleFrom(CONNECTED_APPS_IPC.activity, async (page) =>
    activityOf(await callForPage<AuditAnswer>(registry, page, 'audit.list')),
  );
  handleFrom(
    CONNECTED_APPS_IPC.chooseFolder,
    async (page): Promise<PickedFolder | null> => {
      const folder = await deps.chooseFolder(page);
      if (!folder) return null;
      return {
        token: picks.add(page.id, folder),
        label: folderLabel(folder, home),
      };
    },
  );
  handleFrom(CONNECTED_APPS_IPC.add, async (page, raw: unknown) => {
    const draft = draftFrom(raw, (token) => picks.folderOf(page.id, token));
    const made = await callForPage<GrantWithKey>(
      registry,
      page,
      'grants.create',
      draft,
    );
    // The folders went into the grant; the page picks afresh next time.
    picks.forget(page.id);
    return withKey(made);
  });
  handleFrom(CONNECTED_APPS_IPC.revoke, async (page, id: unknown) => {
    await callForPage(registry, page, 'grants.revoke', { id });
  });
  handleFrom(CONNECTED_APPS_IPC.rotate, async (page, id: unknown) =>
    withKey(
      await callForPage<GrantWithKey>(registry, page, 'grants.rotate', { id }),
    ),
  );
  handleFrom(CONNECTED_APPS_IPC.copy, (_page, text: unknown) =>
    copyConcealed(deps.clipboard, text),
  );

  return {
    /** Lets go of the folders a page picked, as it goes. */
    forgetPage: (page: number) => picks.forget(page),
  };
}
