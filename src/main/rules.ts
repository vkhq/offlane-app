// SPDX-License-Identifier: GPL-3.0-or-later
// Folder rules, for the Recipes page's Folder Rules tab: the core keeps,
// checks, watches and runs them (`rules.*`), and each channel here asks it
// as the page. What reaches the page holds no path: a rule's folders are
// named to the page by tokens it was given for them, with words to show,
// and swapped back before the core sees the rule; a folder is chosen in the
// system's own dialog, shown here; what a rule did is told by file names.
//
// A rule's run is the core's own: what a recipe then does with its results
// (copies them, shows them in Finder, puts them on the tray) is done only
// for runs a person starts, so nothing here acts on a rule's results.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';

import type {
  DryRunFile,
  FolderRule,
  RuleAction,
  RulesList,
} from 'offlane-core/shared/rules/types';
import type { PageFolder } from '../shared/recipes/ipc';
import {
  actionForPage,
  actionParams,
  hereParams,
  logParams,
  type PageDryRun,
  type PageRuleAnswer,
  type PageRulesList,
  pauseParams,
  ruleForPage,
  ruleFromPage,
  ruleIdParams,
  RULES_IPC,
} from '../shared/rules/ipc';
import { folderLabel } from './connectedApps';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';
import { PageFolders } from './recipes';

export type RulesIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  registry: MethodTable;
  appOrigin: string;
  /** The person's home folder, which folders are shown from as "~". */
  home: string;
  /** A token no one can guess. */
  token: () => string;
  /** The system's folder dialog over the page's window; null for none. */
  chooseFolder: (page: WebContents) => Promise<string | null>;
};

export function registerRulesIpc(deps: RulesIpcDeps) {
  const { registry, ipcHandle, home } = deps;
  const { handleFrom } = screenHandlers(deps);
  const folders = new PageFolders(deps.token);
  const labelOf = (folder: string) => folderLabel(folder, home);
  const forPage = (page: WebContents) => (rule: FolderRule) =>
    ruleForPage(rule, (folder) => folders.tokenOf(page.id, folder), labelOf);
  const fromPage = (page: WebContents, raw: unknown) =>
    ruleFromPage(raw, (token) => folders.folderOf(page.id, token));
  const call = <T>(page: WebContents, method: string, params?: unknown) =>
    callForPage<T>(registry, page, method, params);
  /** A rule as the core answered it, kept or refused, for the page. */
  const answered = (
    page: WebContents,
    answer: { ok: true; rule: FolderRule } | { ok: false; problem: string },
  ): PageRuleAnswer =>
    answer.ok ? { ok: true, rule: forPage(page)(answer.rule) } : answer;

  handleFrom(RULES_IPC.list, async (page): Promise<PageRulesList> => {
    const { paused, rules } = await call<RulesList>(page, 'rules.list');
    return {
      paused,
      rules: rules.map(({ rule, ...view }) => ({
        ...view,
        rule: forPage(page)(rule),
      })),
    };
  });
  handleFrom(RULES_IPC.save, async (page, raw: unknown) =>
    answered(
      page,
      await call(page, 'rules.save', { rule: fromPage(page, raw) }),
    ),
  );
  ipcHandle(RULES_IPC.remove, 'rules.remove', ruleIdParams);
  ipcHandle(RULES_IPC.pause, 'rules.pause', pauseParams);
  // What a rule being made would do: answered with names alone.
  handleFrom(
    RULES_IPC.dryRun,
    async (page, raw: unknown): Promise<PageDryRun> =>
      call<
        | { ok: true; files: DryRunFile[]; more: number }
        | { ok: false; problem: string }
      >(page, 'rules.dryRun', { rule: fromPage(page, raw) }),
  );
  ipcHandle(RULES_IPC.runHere, 'rules.runHere', hereParams);
  handleFrom(RULES_IPC.log, async (page, before: unknown) => {
    const { actions, more } = await call<{
      actions: RuleAction[];
      more: boolean;
    }>(page, 'rules.log', logParams(before));
    return {
      actions: actions.map((action) => actionForPage(action, labelOf)),
      more,
    };
  });
  ipcHandle(RULES_IPC.undo, 'rules.undo', actionParams);
  handleFrom(
    RULES_IPC.chooseFolder,
    async (page): Promise<PageFolder | null> => {
      const folder = await deps.chooseFolder(page);
      if (folder === null) return null;
      return {
        folder: folders.tokenOf(page.id, folder),
        label: labelOf(folder),
      };
    },
  );

  return {
    /** Lets go of the folders a page was given, as it goes. */
    forgetPage: (page: number) => folders.forget(page),
  };
}
