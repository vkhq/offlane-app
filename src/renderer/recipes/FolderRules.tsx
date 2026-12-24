import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import type { FileKind } from 'offlane-core/shared/fileKinds';
import type { RecipeSummary } from 'offlane-core/shared/recipes/types';
import {
  MAX_NAME_PATTERN,
  type RuleUndo,
} from 'offlane-core/shared/rules/types';
import { leftWords } from '../../shared/recipes/words';
import {
  blankDraft,
  draftOf,
  kindOf,
  originalChoice,
  ruleOf,
  sameDraft,
  setFolder,
  setKind,
  setName,
  setOriginal,
  setRecipe,
  setSize,
  type SizeLimit,
  sizeLimitOf,
} from '../../shared/rules/editor';
import type {
  PageDraft,
  PageDryRun,
  PageRuleAction,
  PageRulesList,
  PageRuleView,
} from '../../shared/rules/ipc';
import {
  busyWords,
  folderName,
  kindName,
  RULE_KINDS,
  RULE_RESULTS_NOTE,
  ruleSentence,
  SIZE_UNITS,
  type SizeUnit,
  sizeParts,
  STATE_WORDS,
} from '../../shared/rules/sentence';
import { deleteRuleAsk } from '../components/askWords';
import { ChevronLeft, FolderOpen, Plus } from '../components/icons';
import { AskOver } from '../components/StopRunsDialog';
import { focusRow } from '../focusRow';
import { useTabRequest, useTabState } from '../tabState';
import { rowAction } from './RecipeList';
import { mainButton, quietButton } from './SaveRecipeSheet';

/** Words for an error, as the page shows them. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : 'That didn’t work. Try again.';

/** A choice set inside the sentence: as quiet as the words around it. */
const inline =
  'h-7 rounded-lg bg-group px-2 text-[13px] font-medium text-ink outline-none focus:ring-3 focus:ring-accent/50 disabled:opacity-50';

/** How long after a change the dry run is asked for again, in ms. */
const DRY_RUN_WAIT = 300;

/** A recipe's name by its id, or words for one that is gone. */
const recipeNameOf = (recipes: readonly RecipeSummary[], id: string) =>
  recipes.find((recipe) => recipe.id === id)?.name ?? null;

/** A rule's sentence, from the page's rule. */
export const sentenceOf = (
  draft: PageDraft,
  recipes: readonly RecipeSummary[],
): string =>
  ruleSentence({
    match: draft.match,
    folder: draft.folder?.label ?? null,
    recipe: recipeNameOf(recipes, draft.recipeId),
    original:
      typeof draft.original === 'object'
        ? { moveTo: { label: draft.original.moveTo.label } }
        : draft.original,
  });

/**
 * The rules kept, each as its sentence, how it stands (in words, not
 * colour alone) and what it is doing; Pause All Rules over them; and a way
 * to make one. A rule that stopped itself, or can't read its folder, says
 * why beside it.
 */
export function RuleRows({
  list,
  recipes,
  note,
  onNew,
  onEdit,
  onOff,
  onDelete,
  onPause,
  onOpenSettings,
}: {
  /** Null while it is asked for. */
  list: PageRulesList | null;
  recipes: readonly RecipeSummary[];
  /** What the last thing done came to, or why it couldn't be done. */
  note: string | null;
  onNew: () => void;
  onEdit: (view: PageRuleView) => void;
  onOff: (view: PageRuleView) => void;
  onDelete: (view: PageRuleView) => void;
  onPause: (paused: boolean) => void;
  onOpenSettings: () => void;
}) {
  const rules = list?.rules ?? [];
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4">
        <div className="min-w-0">
          <h1 className="font-serif text-[36px] leading-tight font-semibold tracking-[-0.02em]">
            Folder Rules
          </h1>
          <p className="pt-2 text-[14px] text-ink/70">
            Run a recipe on each file that arrives in a folder.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {rules.length > 0 && (
            <button
              type="button"
              onClick={() => onPause(!list?.paused)}
              className={quietButton}
            >
              {list?.paused ? 'Resume All Rules' : 'Pause All Rules'}
            </button>
          )}
          <button
            type="button"
            data-new-row
            onClick={onNew}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-canvas outline-none focus-visible:ring-3 focus-visible:ring-accent/50"
          >
            <Plus size={14} />
            New Rule
          </button>
        </div>
      </div>
      {note && (
        <p role="status" className="pb-2 text-[13px] text-ink-soft">
          {note}
        </p>
      )}
      {list?.paused && (
        <p className="pb-2 text-[13px] text-ink-soft">
          All rules are paused. Files that arrive meanwhile are taken once they
          carry on.
        </p>
      )}
      {list === null ? null : rules.length === 0 ? (
        <div className="flex flex-col items-center gap-1 pt-10 pb-6 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-canvas text-ink-soft ring-1 ring-feed-ring">
            <FolderOpen size={18} />
          </span>
          <p className="pt-3 text-[14px] font-medium">No folder rules yet</p>
          <p className="text-ink-soft">
            Make one to compress, convert or tidy files as they arrive.
          </p>
        </div>
      ) : (
        <ul
          aria-label="Folder Rules"
          className="-mx-2 flex flex-col gap-1 pt-2"
        >
          {rules.map((view) => {
            const sentence = sentenceOf(view.rule, recipes);
            const busy = busyWords(view.running, view.pending);
            const state = STATE_WORDS[view.state];
            const troubled =
              view.stopped || view.state === 'refused' || view.state === 'away';
            return (
              <li
                key={view.rule.id}
                className="group flex items-center gap-2 rounded-[18px] pr-2 hover:bg-ink/[0.035] focus-within:bg-ink/[0.035]"
              >
                <button
                  type="button"
                  data-row={view.rule.id}
                  aria-label={`${sentence} ${state}.`}
                  onClick={() => onEdit(view)}
                  className="flex min-w-0 flex-1 items-start gap-3 rounded-[18px] p-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-accent/50"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-group text-ink">
                    <FolderOpen size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-feed-ink">
                      {sentence}
                    </span>
                    <span className="block pt-0.5 text-[13px] text-feed-meta">
                      {state}
                      {busy && ` · ${busy}`}
                    </span>
                    {view.note && (
                      <span
                        className={`block pt-0.5 text-[12px] ${troubled ? 'text-brand-text' : 'text-ink-soft'}`}
                      >
                        {view.note}
                      </span>
                    )}
                  </span>
                </button>
                {view.state === 'refused' && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className={rowAction}
                  >
                    Open System Settings
                  </button>
                )}
                {view.rule.on ? (
                  <button
                    type="button"
                    aria-label={`Turn Off the Rule for ${folderName(view.rule.folder.label)}`}
                    onClick={() => onOff(view)}
                    className={rowAction}
                  >
                    Turn Off
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={`Turn On the Rule for ${folderName(view.rule.folder.label)}…`}
                    onClick={() => onEdit(view)}
                    className={rowAction}
                  >
                    Turn On…
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Delete the Rule for ${folderName(view.rule.folder.label)}`}
                  onClick={() => onDelete(view)}
                  className={rowAction}
                >
                  Delete
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="pt-4 text-[12px] text-ink-soft">{RULE_RESULTS_NOTE}</p>
    </>
  );
}

/**
 * What a rule would do with each file in its folder now: which it would
 * run on, and why it passes over the rest. Files already there are never
 * taken by the rule itself; for a kept rule, those it would run on can be
 * chosen and run on by hand (`onRunHere`).
 */
export function DryRunList({
  dry,
  folder,
  chosen,
  onChoose,
  onRunHere,
}: {
  /** Null while it is asked for. */
  dry: PageDryRun | null;
  /** The folder's words. */
  folder: string;
  /** The files chosen to run on by hand, by name. */
  chosen: ReadonlySet<string>;
  onChoose: (name: string, on: boolean) => void;
  /** For a kept rule, unchanged: runs it on the files chosen. */
  onRunHere?: () => void;
}) {
  const headingId = useId();
  if (dry === null) {
    return (
      <p role="status" className="pt-6 text-[13px] text-ink-soft">
        Looking in {folderName(folder)}…
      </p>
    );
  }
  if (!dry.ok) {
    return (
      <p role="alert" className="pt-6 text-[13px] text-brand-text">
        {dry.problem}
      </p>
    );
  }
  const runs = dry.files.filter(({ will }) => will === 'run');
  const picked = runs.filter(({ name }) => chosen.has(name)).length;
  return (
    <section aria-labelledby={headingId} className="pt-6">
      <h2
        id={headingId}
        className="pb-1 text-[12px] font-semibold text-ink-soft"
      >
        In {folderName(folder)} Now
      </h2>
      <p className="pb-2 text-[12px] text-ink-soft">
        A rule takes only files that arrive once it’s on. It would run on{' '}
        {runs.length === 1 ? '1 file' : `${runs.length} files`} here now; these
        are left alone unless you run it on them.
      </p>
      {dry.files.length === 0 ? (
        <p className="text-[13px] text-ink-soft">The folder is empty.</p>
      ) : (
        <ul
          aria-label={`Files in ${folderName(folder)}`}
          className="flex max-h-60 flex-col gap-0.5 overflow-y-auto rounded-xl bg-group/60 p-2"
        >
          {dry.files.map((file) => (
            <li
              key={file.name}
              className="flex min-w-0 items-center gap-2 px-1 text-[13px]"
            >
              {file.will === 'run' && onRunHere ? (
                <label className="flex min-w-0 flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={chosen.has(file.name)}
                    onChange={(event) =>
                      onChoose(file.name, event.target.checked)
                    }
                    className="accent-accent"
                  />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                </label>
              ) : (
                <span
                  className={`min-w-0 flex-1 truncate ${file.will === 'skip' ? 'text-ink-soft' : ''}`}
                >
                  {file.name}
                </span>
              )}
              <span className="shrink-0 text-[12px] text-ink-soft">
                {file.will === 'run' ? 'Would Run' : file.why}
              </span>
            </li>
          ))}
        </ul>
      )}
      {dry.more > 0 && (
        <p className="pt-1 text-[12px] text-ink-soft">
          And {dry.more} more not listed.
        </p>
      )}
      {onRunHere && runs.length > 0 && (
        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={picked === 0}
            onClick={onRunHere}
            className={quietButton}
          >
            {picked === 1 ? 'Run on 1 File' : `Run on ${picked} Files`}
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * A rule being made, as one sentence set part by part: "When [a video]
 * [larger than] [50] [MB] arrives in [Downloads], run [Video for Email] and
 * [keep the original]." The whole sentence is said under it, and why the
 * core refused it, if it did.
 */
export function RuleEditor({
  draft,
  recipes,
  changed,
  saving,
  problem,
  done,
  onChange,
  onChooseFolder,
  onChooseMoveTo,
  onSave,
  onTurnOn,
  onTurnOff,
  onBack,
  onDelete,
  canTurnOn,
  dryRun,
}: {
  draft: PageDraft;
  recipes: readonly RecipeSummary[];
  /** It differs from what is kept, or isn't kept yet. */
  changed: boolean;
  saving: boolean;
  /** Why the core refused it, when it did. */
  problem: string | null;
  /** What was last done with it, such as a run started by hand. */
  done: string | null;
  onChange: (draft: PageDraft) => void;
  onChooseFolder: () => void;
  onChooseMoveTo: () => void;
  onSave: () => void;
  onTurnOn: () => void;
  onTurnOff: () => void;
  onBack: () => void;
  /** Offered once it is kept. */
  onDelete?: () => void;
  /** Its dry run was shown, as it is now. */
  canTurnOn: boolean;
  dryRun: ReactNode;
}) {
  const sentenceId = useId();
  const size = sizeLimitOf(draft.match);
  const bytes = draft.match.minBytes ?? draft.match.maxBytes;
  const shown = bytes === undefined ? null : sizeParts(bytes);
  const [amount, setAmount] = useState(shown ? String(shown.amount) : '50');
  const [unit, setUnit] = useState<SizeUnit>(shown?.unit ?? 'MB');
  const [sizeProblem, setSizeProblem] = useState<string | null>(null);
  const changeSize = (limit: SizeLimit, text: string, to: SizeUnit) => {
    setAmount(text);
    setUnit(to);
    const next = setSize(draft, limit, text, to);
    setSizeProblem(next.problem);
    if (!next.problem) onChange(next.draft);
  };
  const choice = originalChoice(draft.original);
  const complete = ruleOf(draft) !== null;
  const canSave = !saving && changed && complete && sizeProblem === null;
  return (
    <form
      aria-label="Folder Rule"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave();
      }}
    >
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 flex h-7 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-ink-soft outline-none hover:bg-ink/5 hover:text-ink focus-visible:ring-3 focus-visible:ring-accent/50"
      >
        <ChevronLeft size={14} />
        Folder Rules
      </button>
      <h1 className="pt-5 font-serif text-[28px] leading-tight font-semibold tracking-[-0.02em]">
        {draft.id ? 'Folder Rule' : 'New Folder Rule'}
      </h1>

      <fieldset
        aria-describedby={sentenceId}
        className="flex flex-wrap items-center gap-x-1.5 gap-y-2 pt-5 text-[15px] leading-8"
      >
        <legend className="sr-only">What the rule does</legend>
        <span>When</span>
        <select
          aria-label="Kind of File"
          value={kindOf(draft.match) ?? ''}
          onChange={(event) =>
            onChange(
              setKind(draft, (event.target.value || null) as FileKind | null),
            )
          }
          className={inline}
        >
          <option value="">any file</option>
          {RULE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kindName(kind)}
            </option>
          ))}
        </select>
        <select
          aria-label="Size"
          value={size}
          onChange={(event) =>
            changeSize(event.target.value as SizeLimit, amount, unit)
          }
          className={inline}
        >
          <option value="any">of any size</option>
          <option value="larger">larger than</option>
          <option value="smaller">smaller than</option>
        </select>
        {size !== 'any' && (
          <>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Size Amount"
              aria-invalid={sizeProblem !== null}
              value={amount}
              onChange={(event) => changeSize(size, event.target.value, unit)}
              className={`${inline} w-16 select-text`}
            />
            <select
              aria-label="Size Unit"
              value={unit}
              onChange={(event) =>
                changeSize(size, amount, event.target.value as SizeUnit)
              }
              className={inline}
            >
              {Object.keys(SIZE_UNITS).map((one) => (
                <option key={one} value={one}>
                  {one}
                </option>
              ))}
            </select>
          </>
        )}
        <span>arrives in</span>
        <button type="button" onClick={onChooseFolder} className={inline}>
          {draft.folder ? folderName(draft.folder.label) : 'Choose a Folder…'}
        </button>
        <span className="-ml-1.5">, run</span>
        <select
          aria-label="Recipe"
          value={draft.recipeId}
          onChange={(event) => onChange(setRecipe(draft, event.target.value))}
          className={inline}
        >
          <option value="" disabled>
            Choose a Recipe…
          </option>
          {recipes.map((recipe) => (
            <option
              key={recipe.id}
              value={recipe.id}
              disabled={recipe.problem !== null}
            >
              {recipe.name}
            </option>
          ))}
        </select>
        <span>and</span>
        <select
          aria-label="The Original"
          value={choice}
          onChange={(event) => {
            const now = event.target.value;
            if (now === 'move') onChooseMoveTo();
            else onChange(setOriginal(draft, now as 'keep' | 'trash'));
          }}
          className={inline}
        >
          <option value="keep">keep the original</option>
          <option value="trash">move the original to the Trash</option>
          <option value="move">move the original to…</option>
        </select>
        {typeof draft.original === 'object' && (
          <button type="button" onClick={onChooseMoveTo} className={inline}>
            {folderName(draft.original.moveTo.label)}
          </button>
        )}
      </fieldset>
      <label className="flex items-center gap-2 pt-3 text-[13px] text-ink-soft">
        Only files named like
        <input
          type="text"
          value={draft.match.name ?? ''}
          maxLength={MAX_NAME_PATTERN}
          placeholder="Any Name"
          onChange={(event) => onChange(setName(draft, event.target.value))}
          className={`${inline} w-48 select-text placeholder:text-ink-faint`}
        />
        <span className="text-[12px]">* and ? match any letters.</span>
      </label>

      <p
        id={sentenceId}
        aria-live="polite"
        className="pt-4 text-[13px] text-ink-soft"
      >
        {sentenceOf(draft, recipes)}
      </p>
      {sizeProblem && (
        <p role="alert" className="pt-1 text-[12px] text-brand-text">
          {sizeProblem}
        </p>
      )}
      {problem && (
        <p role="alert" className="pt-1 text-[12px] text-brand-text">
          {problem}
        </p>
      )}
      {done && (
        <p role="status" className="pt-1 text-[12px] text-ink-soft">
          {done}
        </p>
      )}
      {recipes.length === 0 && (
        <p className="pt-1 text-[12px] text-ink-soft">
          Make a recipe first: a rule runs one.
        </p>
      )}
      <p className="pt-2 text-[12px] text-ink-soft">{RULE_RESULTS_NOTE}</p>

      {dryRun}

      <div className="flex items-center gap-2 pt-8">
        {onDelete && (
          <button type="button" onClick={onDelete} className={rowAction}>
            Delete Rule
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onBack} className={quietButton}>
          {changed ? 'Cancel' : 'Done'}
        </button>
        {draft.on ? (
          <button
            type="button"
            disabled={saving}
            onClick={onTurnOff}
            className={quietButton}
          >
            Turn Off
          </button>
        ) : (
          <button
            type="button"
            disabled={saving || !canTurnOn || sizeProblem !== null}
            onClick={onTurnOn}
            className={quietButton}
          >
            Turn On
          </button>
        )}
        <button type="submit" disabled={!canSave} className={mainButton}>
          {saving ? 'Saving…' : 'Save Rule'}
        </button>
      </div>
    </form>
  );
}

/** What became of a rule's file, in words. */
function originalDone(action: PageRuleAction): string {
  if (action.original === 'trashed') return 'The original went to the Trash.';
  if (action.original === 'moved') {
    return action.movedTo
      ? `The original was moved to ${action.movedTo}.`
      : 'The original was moved.';
  }
  return 'The original was kept.';
}

/** When something was done: the time today, else the day and time. */
function whenWords(at: number, now: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return new Date(now).toDateString() === date.toDateString()
    ? time
    : `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`;
}

/** Whether there is anything of an action's to undo. */
export const canUndo = (action: PageRuleAction): boolean =>
  !action.undone &&
  action.outcome === 'done' &&
  (action.results.length > 0 || action.original === 'moved');

/** What Undo did, in words. */
export function undoWords(said: RuleUndo): string {
  const results = (count: number) =>
    count === 1 ? '1 result' : `${count} results`;
  const parts = [
    said.moved > 0 && `${results(said.moved)} moved to the Trash.`,
    ...leftWords(said, results),
    said.restored && 'The original was put back.',
    said.inTrash &&
      'The original is in the Trash: Put Back in Finder returns it.',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'There was nothing to undo.';
}

/**
 * What the rules did, newest first: each file by its name, how it went,
 * what it saved and what became of the original, with Undo.
 */
export function RuleLog({
  actions,
  more,
  folderOf,
  now,
  onUndo,
  onMore,
}: {
  actions: readonly PageRuleAction[];
  more: boolean;
  /** The words for a rule's folder, if it is still kept. */
  folderOf: (ruleId: string) => string | null;
  now: number;
  onUndo: (action: PageRuleAction) => void;
  onMore: () => void;
}) {
  if (actions.length === 0) return null;
  return (
    <section aria-label="What Rules Did">
      <h2 className="pt-10 pb-3 text-[13px] leading-5 font-medium text-feed-heading uppercase">
        What Rules Did
      </h2>
      <ul className="flex flex-col gap-1">
        {actions.map((action) => {
          const folder = folderOf(action.ruleId);
          const outcome =
            action.outcome === 'done'
              ? action.results.length === 1
                ? `Saved ${action.results[0]}.`
                : `Saved ${action.results.length} files.`
              : action.outcome === 'failed'
                ? 'Failed.'
                : 'Cancelled.';
          return (
            <li
              key={action.id}
              className="flex items-start gap-3 rounded-xl px-1 py-1.5 text-[13px]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {action.file}
                </span>
                <span className="block text-[12px] text-ink-soft">
                  {whenWords(action.at, now)}
                  {folder && ` · ${folderName(folder)}`}
                  {action.byHand && ' · Run by Hand'}
                  {' · '}
                  {outcome} {action.outcome === 'done' && originalDone(action)}
                  {action.undone && ' Undone.'}
                </span>
                {action.error && (
                  <span
                    className={`block text-[12px] ${action.outcome === 'failed' ? 'text-brand-text' : 'text-ink-soft'}`}
                  >
                    {action.error}
                  </span>
                )}
              </span>
              {canUndo(action) && (
                <button
                  type="button"
                  aria-label={`Undo ${action.file}`}
                  onClick={() => onUndo(action)}
                  className={rowAction}
                >
                  Undo
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {more && (
        <div className="pt-2">
          <button type="button" onClick={onMore} className={quietButton}>
            Show More
          </button>
        </div>
      )}
    </section>
  );
}

/** A rule being made: as it is now, and as it was kept (null for one not
 *  kept yet). */
/** `at` tells one opened from the next, so an answer about it never lands
 *  in another. */
export type RuleEditing = {
  at: string;
  draft: PageDraft;
  kept: PageDraft | null;
};

/**
 * The Folder Rules tab: the rules, each as a sentence; the editor, where a
 * rule's dry run is shown before it can be turned on; and what the rules
 * did, with Undo. Everything is the core's to keep and run; the page holds
 * no path, only names and the tokens main gives it.
 */
export function FolderRulesTab({
  recipes,
  editing,
  setEditing,
}: {
  recipes: readonly RecipeSummary[];
  /** Kept with the tab by the page, so it is still there after switching. */
  editing: RuleEditing | null;
  setEditing: Dispatch<SetStateAction<RuleEditing | null>>;
}) {
  const [list, setList] = useState<PageRulesList | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Kept with the tab, as an answer may come once another tab is showing.
  const [problem, setProblem] = useTabState<string | null>(
    'view:rule-problem',
    null,
  );
  const [done, setDone] = useTabState<string | null>('view:rule-done', null);
  const [saving, askSave] = useTabRequest('save-rule');
  const [dry, setDry] = useState<{ key: string; answer: PageDryRun } | null>(
    null,
  );
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [log, setLog] = useState<{
    actions: PageRuleAction[];
    more: boolean;
  }>({ actions: [], more: false });
  const [deleting, setDeleting] = useState<PageRuleView | null>(null);

  const rows = useRef<HTMLDivElement>(null);
  /** The rule being deleted and the one after it, until it has gone from
   *  the list: the focus then goes to the next. */
  const going = useRef<{ id: string; next: string | null } | null>(null);
  useEffect(() => {
    const left = going.current;
    if (!left || !list || editing) return;
    if (list.rules.some(({ rule: one }) => one.id === left.id)) return;
    going.current = null;
    focusRow(rows.current, [left.next]);
  }, [list, editing]);
  const deletes = ({ rule: { id } }: PageRuleView) => {
    const kept = list?.rules ?? [];
    const at = kept.findIndex(({ rule: one }) => one.id === id);
    going.current = { id, next: kept[at + 1]?.rule.id ?? null };
  };

  const reload = useCallback(() => {
    window.rules
      .list()
      .then(setList)
      .catch((error: unknown) => setNote(wordsOf(error)));
    window.rules
      .log()
      .then(setLog)
      .catch((error: unknown) => setNote(wordsOf(error)));
  }, []);
  useEffect(reload, [reload]);
  useEffect(() => window.rules.onChanged(reload), [reload]);

  // The dry run of the rule being made, asked for again a moment after it
  // changes: only once its folder and recipe are chosen.
  const rule = editing ? ruleOf(editing.draft) : null;
  const key = rule ? JSON.stringify(rule) : null;
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!rule || key === null) return;
    asked.current = key;
    const timer = setTimeout(() => {
      window.rules
        .dryRun(rule)
        .then((answer) => {
          if (asked.current !== key) return;
          setDry({ key, answer });
          // Those it would run on are chosen to begin with.
          if (answer.ok) {
            setChosen(
              new Set(
                answer.files
                  .filter(({ will }) => will === 'run')
                  .map(({ name }) => name),
              ),
            );
          }
        })
        .catch((error: unknown) => {
          if (asked.current === key) {
            setDry({ key, answer: { ok: false, problem: wordsOf(error) } });
          }
        });
    }, DRY_RUN_WAIT);
    return () => clearTimeout(timer);
    // The key stands for the rule.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const open = (draft: PageDraft, kept: PageDraft | null) => {
    // What a save of the one before says is no longer wanted.
    askSave().done();
    setEditing({ at: crypto.randomUUID(), draft, kept });
    setProblem(null);
    setDone(null);
    setDry(null);
    setNote(null);
  };
  const close = () => {
    setEditing(null);
    setProblem(null);
    setDry(null);
    reload();
  };
  const changed =
    !!editing && (!editing.kept || !sameDraft(editing.draft, editing.kept));

  /** Keeps the rule, turned on or off as `on` says. */
  const save = async (on: boolean) => {
    if (!editing) return;
    const made = ruleOf({ ...editing.draft, on });
    if (!made) return;
    const saved = askSave();
    const { at } = editing;
    setProblem(null);
    setDone(null);
    try {
      const answer = await window.rules.save(made);
      if (!answer.ok) {
        if (saved.latest()) setProblem(answer.problem);
        return;
      }
      const kept = draftOf(answer.rule);
      setEditing((now) => {
        if (now?.at !== at) return now;
        // Changed while it was being saved: the changes stay, unsaved.
        const draft =
          now.draft === editing.draft
            ? kept
            : { ...now.draft, id: kept.id, on: kept.on };
        return { at, draft, kept };
      });
      reload();
    } catch (error) {
      if (saved.latest()) setProblem(wordsOf(error));
    } finally {
      saved.done();
    }
  };

  const chooseFolder = (
    then: (folder: { folder: string; label: string }) => void,
  ) => {
    window.rules
      .chooseFolder()
      .then((folder) => {
        if (folder) then(folder);
      })
      .catch((error: unknown) => setProblem(wordsOf(error)));
  };

  if (editing) {
    const { at, draft } = editing;
    /** Changes the rule as it is by now, while it is the one open. */
    const changeDraft = (change: (now: PageDraft) => PageDraft) =>
      setEditing((now) =>
        now?.at === at ? { ...now, draft: change(now.draft) } : now,
      );
    const shown = dry && dry.key === key ? dry.answer : null;
    const keptAsIs = !!editing.kept && !changed && draft.id !== '';
    return (
      <>
        <RuleEditor
          draft={draft}
          recipes={recipes}
          changed={changed}
          saving={saving}
          problem={problem}
          done={done}
          canTurnOn={shown?.ok === true}
          onChange={(next) => {
            setEditing({ ...editing, draft: next });
            setProblem(null);
            setDone(null);
          }}
          onChooseFolder={() =>
            chooseFolder((folder) =>
              changeDraft((now) => setFolder(now, folder)),
            )
          }
          onChooseMoveTo={() =>
            chooseFolder((folder) =>
              changeDraft((now) => setOriginal(now, { moveTo: folder })),
            )
          }
          onSave={() => void save(draft.on)}
          onTurnOn={() => void save(true)}
          onTurnOff={() => void save(false)}
          onBack={close}
          {...(editing.kept && {
            onDelete: () => {
              const view = list?.rules.find(
                (one) => one.rule.id === editing.kept?.id,
              );
              if (view) setDeleting(view);
            },
          })}
          dryRun={
            draft.folder && rule ? (
              <DryRunList
                dry={shown}
                folder={draft.folder.label}
                chosen={chosen}
                onChoose={(name, on) =>
                  setChosen((now) => {
                    const next = new Set(now);
                    if (on) next.add(name);
                    else next.delete(name);
                    return next;
                  })
                }
                {...(keptAsIs && {
                  onRunHere: () => {
                    const names = shown?.ok
                      ? shown.files
                          .filter(
                            ({ will, name }) =>
                              will === 'run' && chosen.has(name),
                          )
                          .map(({ name }) => name)
                      : [];
                    if (names.length === 0) return;
                    setProblem(null);
                    setDone(null);
                    window.rules
                      .runHere(draft.id, names)
                      .then(({ started }) =>
                        setDone(
                          started === 1
                            ? 'Started on 1 file.'
                            : `Started on ${started} files.`,
                        ),
                      )
                      .catch((error: unknown) => setProblem(wordsOf(error)));
                  },
                })}
              />
            ) : null
          }
        />
        {deleting && (
          <DeleteRule
            view={deleting}
            onClose={() => setDeleting(null)}
            onDeleting={() => deletes(deleting)}
            onDeleted={close}
            onFailed={(error) => {
              going.current = null;
              setProblem(wordsOf(error));
            }}
          />
        )}
      </>
    );
  }

  const folders = new Map(
    (list?.rules ?? []).map(({ rule: one }) => [one.id, one.folder.label]),
  );
  return (
    <div ref={rows}>
      <RuleRows
        list={list}
        recipes={recipes}
        note={note}
        onNew={() => open(blankDraft(), null)}
        onEdit={(view) => {
          const draft = draftOf(view.rule);
          open(draft, draft);
        }}
        onOff={(view) => {
          window.rules
            .save({ ...view.rule, on: false })
            .then((answer) => {
              if (!answer.ok) setNote(answer.problem);
              reload();
            })
            .catch((error: unknown) => setNote(wordsOf(error)));
        }}
        onDelete={setDeleting}
        onPause={(paused) => {
          window.rules
            .pause(paused)
            .then(reload)
            .catch((error: unknown) => setNote(wordsOf(error)));
        }}
        onOpenSettings={() =>
          void window.downloader?.openPrivacySettings().catch(() => {})
        }
      />
      <RuleLog
        actions={log.actions}
        more={log.more}
        folderOf={(id) => folders.get(id) ?? null}
        now={Date.now()}
        onUndo={(action) => {
          window.rules
            .undo(action.id)
            .then((said) => {
              setNote(undoWords(said));
              reload();
            })
            .catch((error: unknown) => setNote(wordsOf(error)));
        }}
        onMore={() => {
          const last = log.actions.at(-1);
          if (!last) return;
          window.rules
            .log(last.id)
            .then((next) =>
              setLog((now) => ({
                actions: [...now.actions, ...next.actions],
                more: next.more,
              })),
            )
            .catch((error: unknown) => setNote(wordsOf(error)));
        }}
      />
      {deleting && (
        <DeleteRule
          view={deleting}
          onClose={() => setDeleting(null)}
          onDeleting={() => deletes(deleting)}
          onDeleted={reload}
          onFailed={(error) => {
            going.current = null;
            setNote(wordsOf(error));
          }}
        />
      )}
    </div>
  );
}

/** Asks before a rule is deleted, over the whole window: the page it is on
 *  scrolls and fades at its foot. */
export function DeleteRule({
  view,
  onClose,
  onDeleting,
  onDeleted,
  onFailed,
}: {
  view: PageRuleView;
  onClose: () => void;
  /** Told as it is sent to be deleted, before the list changes. */
  onDeleting: () => void;
  onDeleted: () => void;
  onFailed: (error: unknown) => void;
}) {
  return (
    <AskOver
      {...deleteRuleAsk(folderName(view.rule.folder.label))}
      onConfirm={() => {
        onClose();
        onDeleting();
        window.rules.remove(view.rule.id).then(onDeleted).catch(onFailed);
      }}
      onCancel={onClose}
    />
  );
}
