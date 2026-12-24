import { useId, useRef } from 'react';

import type { RecipeTools } from 'offlane-core/shared/recipes/check';
import type { Values } from 'offlane-core/shared/recipes/types';
import type { Options } from 'offlane-core/shared/tools';
import type { PageRecipe, RecipeRunPage } from '../../shared/recipes/ipc';
import { ProgressBar } from '../components/ProgressBar';
import { type StepBar, stepValues } from './RecipeEditor';
import { rowAction } from './RecipeList';
import { quietButton, type ToolLook } from './SaveRecipeSheet';
import { SavesToLine } from '../toolkit/SavesTo';
import { savedLines } from '../../shared/savesTo';

/** How a run stands, in words. */
export function runWords(run: RecipeRunPage): string {
  switch (run.state) {
    case 'running':
      return run.steps > 1
        ? `Step ${run.step} of ${run.steps} · ${run.progress}%`
        : `${run.progress}%`;
    case 'done':
      return run.failed.length > 0
        ? `Done, but ${run.failed.length} of ${run.files} failed`
        : run.results.length === 1
          ? 'Done'
          : `Done · ${run.results.length} files`;
    case 'failed':
      return 'It didn’t work';
    case 'cancelled':
      return 'Cancelled';
  }
}

/**
 * Try It: runs the recipe as it is kept on files the person drops or picks,
 * asking first for what its steps ask for each time, and follows the run:
 * how far it is, what a step is doing while that can't move, what it saved
 * and what failed, with Cancel, Show in Finder and Undo. The files chosen
 * are held until Try, which says under it where the results will be saved,
 * by the recipe's own Results choice. A recipe that has changed since it was
 * kept is saved first.
 */
export function TryRecipe({
  recipe,
  changed,
  tools,
  look,
  run,
  asked,
  note,
  chosen,
  savesTo,
  onAsk,
  onChoose,
  onTry,
  onCancel,
  onUndo,
  onReveal,
  Bar,
}: {
  recipe: PageRecipe;
  changed: boolean;
  tools: RecipeTools;
  look: ToolLook;
  /** The last run started here, as it now stands. */
  run: RecipeRunPage | null;
  /** What each step asks for, as set here for this run. */
  asked: readonly (Values | null)[];
  /** What the last thing done came to, or why it couldn't be done. */
  note: string | null;
  /** The files chosen to try it on, held until Try; null for none. */
  chosen: readonly File[] | null;
  /** Where a run on them would save its results, said under Try (see
   *  shared/savesTo.ts); null while not known. */
  savesTo: string | null;
  onAsk: (at: number, key: string, value: Values[string]) => void;
  /** Files dropped or picked: held, not yet run. */
  onChoose: (files: File[]) => void;
  /** Runs it on the files chosen. */
  onTry: () => void;
  onCancel: () => void;
  onUndo: () => void;
  onReveal: () => void;
  Bar: StepBar;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const savesToId = useId();
  const savedId = useId();
  const running = run?.state === 'running';
  const count = chosen?.length ?? 0;
  // Why what it saved isn't beside the file it was made from, where that
  // wasn't the recipe's or Save Results' choice: under each result, or
  // once under them all when it is the same for every one.
  const saved = run ? savedLines(run.saved, run.results.length) : null;
  const asking = recipe.steps.flatMap((step, at) => {
    const tool = tools(step.toolId);
    if (!tool || !step.ask?.length) return [];
    const options = Object.fromEntries(
      step.ask.flatMap((key) =>
        Object.hasOwn(tool.options, key) ? [[key, tool.options[key]]] : [],
      ),
    ) as Options;
    return [{ at, toolId: step.toolId, name: look(step.toolId).name, options }];
  });
  return (
    <section
      aria-labelledby={titleId}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const files = [...event.dataTransfer.files];
        if (files.length > 0 && !running) onChoose(files);
      }}
      className="mt-6 rounded-[22px] border-2 border-dashed border-line p-4"
    >
      <h2 id={titleId} className="text-[12px] font-semibold text-ink-soft">
        Try It
      </h2>
      {asking.map(({ at, toolId, name, options }) => (
        <div key={at} className="pt-3">
          <p className="pb-1.5 text-[12px] text-ink-soft">
            Step {at + 1}, {name}, asks for:
          </p>
          <Bar
            options={options}
            values={stepValues(options, {
              toolId,
              values: asked[at] ?? {},
            })}
            onChange={(key, value) => onAsk(at, key, value)}
            toolId={toolId}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-3">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          aria-hidden
          tabIndex={-1}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = '';
            if (files.length > 0) onChoose(files);
          }}
        />
        {count > 0 && (
          <button
            type="button"
            disabled={running || recipe.steps.length === 0}
            aria-describedby={savesTo ? savesToId : undefined}
            onClick={onTry}
            className={`${quietButton} disabled:opacity-40`}
          >
            {`${changed ? 'Save and Try' : 'Try'} on ${count === 1 ? '1 File' : `${count} Files`}`}
          </button>
        )}
        <button
          type="button"
          disabled={running || recipe.steps.length === 0}
          onClick={() => picker.current?.click()}
          className={`${quietButton} disabled:opacity-40`}
        >
          {count > 0 ? 'Choose Other Files…' : 'Choose Files…'}
        </button>
        <span className="min-w-0 truncate text-[12px] text-ink-soft">
          {count > 0
            ? (chosen ?? []).map((file) => file.name).join(', ')
            : 'Or drop files here. The originals aren’t changed.'}
        </span>
      </div>
      {count > 0 && savesTo && (
        <SavesToLine id={savesToId} line={savesTo} className="mt-1.5" />
      )}
      {note && (
        <p role="status" className="pt-2 text-[12px] text-ink-soft">
          {note}
        </p>
      )}
      {run && (
        <div aria-live="polite" className="pt-3">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-[13px] font-medium">
              {runWords(run)}
            </p>
            {running && (
              <button type="button" onClick={onCancel} className={rowAction}>
                Cancel
              </button>
            )}
            {run.state !== 'running' && run.results.length > 0 && (
              <>
                <button type="button" onClick={onReveal} className={rowAction}>
                  Show in Finder
                </button>
                <button type="button" onClick={onUndo} className={rowAction}>
                  Undo
                </button>
              </>
            )}
          </div>
          {running && (
            <div className="pt-2">
              <ProgressBar value={run.progress} label={`Trying ${run.name}`} />
              {/* What the step is doing while the bar can't move ("Getting
                  text recognition ready…"), as a tool's own card says it.
                  Apart from the percent, so it is read once as it appears,
                  not again each time the run moves on. */}
              {run.doing && (
                <p className="pt-1.5 text-[12px] text-ink-soft">{run.doing}</p>
              )}
            </div>
          )}
          {run.results.length > 0 && (
            <ul
              aria-label="Saved"
              aria-describedby={saved?.all ? savedId : undefined}
              className="pt-2 text-[12px] text-ink-soft"
            >
              {run.results.map((name, at) => (
                <li key={`${at}:${name}`}>
                  <span className="block truncate">{name}</span>
                  {/* In the item, so it is read with the result; it wraps
                      rather than being cut short. */}
                  {saved?.each[at] && <p>{saved.each[at]}</p>}
                </li>
              ))}
            </ul>
          )}
          {saved?.all && (
            <p id={savedId} className="pt-1 text-[12px] text-ink-soft">
              {saved.all}
            </p>
          )}
          {run.failed.length > 0 && (
            <ul
              aria-label="Failed"
              className="pt-2 text-[12px] text-brand-text"
            >
              {run.failed.map((one, at) => (
                <li key={`${at}:${one.file}`}>
                  {one.file}, at step {one.step}: {one.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
