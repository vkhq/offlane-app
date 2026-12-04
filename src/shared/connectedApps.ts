// Settings › Connected Apps: the AI apps the person has let use Offlane,
// as the main window's page and the app's main speak of them. The core
// keeps the grants themselves; main asks it for them and hands the page
// only what Settings shows. The page names folders by the tokens main gave
// it for the folders the person picked in the system's own dialog, never
// by a path, and an app's key reaches the page only in the answer that made
// it.
//
// No Electron, Node or React here: both sides load it.
import type { GrantOutputs } from 'offlane-core/shared/core/grants';

export const CONNECTED_APPS_IPC = {
  list: 'connected-apps:list',
  activity: 'connected-apps:activity',
  chooseFolder: 'connected-apps:choose-folder',
  add: 'connected-apps:add',
  revoke: 'connected-apps:revoke',
  rotate: 'connected-apps:rotate',
  copy: 'connected-apps:copy',
} as const;

/** An AI app the person connected, as Settings shows it. */
export type ConnectedApp = {
  id: string;
  name: string;
  createdAt: number;
  /** When it last connected; null until it has. */
  lastUsedAt: number | null;
  /** Its key's last four characters, to tell keys apart. */
  keyHint: string;
  /** The tools it may run, by id. */
  tools: string[];
  /** Its folders, as the person reads them: `~/Movies`. */
  folders: string[];
  outputs: GrantOutputs;
  /** Whether it may fetch links from the internet. */
  downloads: boolean;
  expiresAt: number | null;
  revokedAt: number | null;
};

/** A folder the person picked for a new app: a token for main, and how it
 *  reads. */
export type PickedFolder = { token: string; label: string };

/** What the person chose in Add an AI App. Folders are picked folders'
 *  tokens. */
export type NewConnectedApp = {
  name: string;
  tools: string[];
  folders: string[];
  outputs: GrantOutputs;
};

/**
 * An app with a key just made for it, shown once. `program` is the program
 * an AI app starts to reach Offlane, where this app keeps it; null when
 * this build has none.
 */
export type AppKey = { app: ConnectedApp; key: string; program: string | null };

/** One thing an AI app did, as Settings lists it. Files are named, never
 *  given as paths. */
export type ActivityEntry = {
  at: number;
  /** The app's id. */
  app: string;
  method: string;
  /** The tool it ran, by id, if it ran one. */
  tool: string | null;
  files: string[];
  /** Files it named beyond those listed. */
  moreFiles: number;
  outcome: 'done' | 'failed' | 'refused';
};

/** `window.connectedApps`: Settings › Connected Apps. */
export interface ConnectedAppsApi {
  list(): Promise<ConnectedApp[]>;
  /** The newest things AI apps did, newest first. */
  activity(): Promise<ActivityEntry[]>;
  /** Shows the system's folder dialog; null when nothing was picked. */
  chooseFolder(): Promise<PickedFolder | null>;
  add(app: NewConnectedApp): Promise<AppKey>;
  revoke(id: string): Promise<void>;
  /** Gives an app a new key; the old one stops working at once. */
  rotate(id: string): Promise<AppKey>;
  /** Copies a key or a setup, marked so clipboard histories, Offlane's
   *  own too, don't keep it. */
  copy(text: string): Promise<void>;
}
