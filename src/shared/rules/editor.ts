// SPDX-License-Identifier: GPL-3.0-or-later
// A folder rule being made on the Recipes page: the parts its sentence is
// set with, each changed by a pure function, so the screen only draws them.
// The core checks the rule as untrusted when it is kept; this only keeps
// the page from sending what can't be one.
//
// Pure: no Electron, Node or React import.
import type { FileKind } from 'offlane-core/shared/fileKinds';
import { RULE_VERSION, type RuleMatch } from 'offlane-core/shared/rules/types';

import type { PageFolder } from '../recipes/ipc';
import type { PageDraft, PageOriginal, PageRule } from './ipc';
import { sizeBytes, type SizeUnit } from './sentence';

/** A rule not kept yet: off, keeping the original, its folder and recipe
 *  still to choose. */
export const blankDraft = (): PageDraft => ({
  v: RULE_VERSION,
  id: '',
  on: false,
  folder: null,
  match: {},
  recipeId: '',
  original: 'keep',
});

/** A kept rule, to change. */
export const draftOf = (rule: PageRule): PageDraft => structuredClone(rule);

/** The rule a draft makes, once its folder and recipe are chosen. */
export function ruleOf(draft: PageDraft): PageRule | null {
  if (draft.folder === null || draft.recipeId === '') return null;
  return { ...draft, folder: draft.folder };
}

/** Whether two drafts are the same rule, as kept. */
export const sameDraft = (a: PageDraft, b: PageDraft): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** What kind of file it looks for: one, or any. */
export function setKind(draft: PageDraft, kind: FileKind | null): PageDraft {
  const { kinds: _, ...rest } = draft.match;
  return { ...draft, match: kind ? { ...rest, kinds: [kind] } : rest };
}

/** The one kind a rule looks for, or null for any (or more than one). */
export const kindOf = (match: RuleMatch): FileKind | null =>
  match.kinds?.length === 1 ? match.kinds[0] : null;

/** How a size is limited: not at all, or by a least or a most. */
export type SizeLimit = 'any' | 'larger' | 'smaller';

export const sizeLimitOf = (match: RuleMatch): SizeLimit =>
  match.minBytes !== undefined
    ? 'larger'
    : match.maxBytes !== undefined
      ? 'smaller'
      : 'any';

/**
 * The size it looks for, from the editor: none, or larger or smaller than
 * an amount in a unit. An amount that can't be a size leaves the draft as
 * it was, and says why.
 */
export function setSize(
  draft: PageDraft,
  limit: SizeLimit,
  amount: string,
  unit: SizeUnit,
): { draft: PageDraft; problem: string | null } {
  const { minBytes: _min, maxBytes: _max, ...rest } = draft.match;
  if (limit === 'any')
    return { draft: { ...draft, match: rest }, problem: null };
  const bytes = sizeBytes(amount, unit);
  if (bytes === null) return { draft, problem: 'Type a size, such as 50' };
  return {
    draft: {
      ...draft,
      match: {
        ...rest,
        ...(limit === 'larger' ? { minBytes: bytes } : { maxBytes: bytes }),
      },
    },
    problem: null,
  };
}

/** Words its name must hold, or a pattern with * and ?; none for any. */
export function setName(draft: PageDraft, name: string): PageDraft {
  const { name: _, ...rest } = draft.match;
  return { ...draft, match: name ? { ...rest, name } : rest };
}

export function setFolder(draft: PageDraft, folder: PageFolder): PageDraft {
  return { ...draft, folder };
}

export function setRecipe(draft: PageDraft, recipeId: string): PageDraft {
  return { ...draft, recipeId };
}

/** What becomes of the original: kept, binned, or moved to a folder. */
export function setOriginal(
  draft: PageDraft,
  original: PageOriginal,
): PageDraft {
  return { ...draft, original };
}

/** The choice the editor shows for what becomes of the original. */
export const originalChoice = (
  original: PageOriginal,
): 'keep' | 'trash' | 'move' =>
  typeof original === 'object' ? 'move' : original;
