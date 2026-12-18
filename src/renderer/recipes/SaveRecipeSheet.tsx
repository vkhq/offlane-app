import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import type { RecipeTools } from 'offlane-core/shared/recipes/check';
import { MAX_RECIPE_NAME } from 'offlane-core/shared/recipes/types';
import type { Draft } from '../../shared/recipes/draft';
import type { PageAnswer, PageRecipe } from '../../shared/recipes/ipc';
import { stepWords } from '../../shared/recipes/words';
import type { AppIcon } from '../components/icons';

/** How a step's tool is drawn: its name and icon. */
export type ToolLook = (toolId: string) => { name: string; icon: AppIcon };

/** A field for typing, as the app's sheets draw one. */
export const fieldClass =
  'h-7.5 w-full rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50';

/** A quiet button in a sheet's foot. */
export const quietButton =
  'h-8 rounded-lg bg-group px-3.5 text-[13px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-accent/50 disabled:opacity-50';

/** A sheet's main button. */
export const mainButton =
  'h-8 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-canvas outline-none focus-visible:ring-3 focus-visible:ring-accent/50 disabled:opacity-40';

/**
 * A sheet over the page: a dimmed backdrop, and a panel in the app's own
 * sheet look. Escape or a press outside closes it; it takes the focus as it
 * opens, on its first field or button.
 */
export function Sheet({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** As wide as the window at its narrowest lets it be. */
  wide?: boolean;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current
      ?.querySelector<HTMLElement>('input, select, textarea, button')
      ?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal
        aria-labelledby={id}
        className={`flex max-h-[calc(100vh-6rem)] w-full flex-col overflow-hidden rounded-2xl bg-canvas/95 shadow-popup backdrop-blur-2xl backdrop-saturate-150 ${
          wide ? 'max-w-160' : 'max-w-110'
        }`}
      >
        <h2 id={id} className="shrink-0 px-5 pt-5 text-[15px] font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

/**
 * One step of a recipe as a sheet lists it: its number, its tool's icon and
 * name, and its settings in words. A step left out is crossed out, with why
 * beside it, and has no number.
 */
export function StepLine({
  number,
  toolId,
  look,
  words,
  left,
}: {
  number: number | null;
  toolId: string;
  look: ToolLook;
  words: string;
  left?: string;
}) {
  const { name, icon: Icon } = look(toolId);
  return (
    <li className="flex items-start gap-3 py-2">
      <span
        aria-hidden
        className="grid size-5 shrink-0 place-items-center pt-0.5 text-[12px] text-ink-faint tabular-nums"
      >
        {number ?? ''}
      </span>
      <Icon
        size={16}
        className={`mt-0.5 shrink-0 ${left ? 'text-ink-faint' : 'text-ink-soft'}`}
      />
      <span className="min-w-0 flex-1">
        {left ? (
          <>
            <del className="block text-[13px] font-medium text-ink-faint">
              {name}
            </del>
            <span className="block text-[12px] text-ink-soft">
              Left out. {left}.
            </span>
          </>
        ) : (
          <>
            <span className="block text-[13px] font-medium">{name}</span>
            {words && (
              <span className="block text-[12px] text-ink-soft">{words}</span>
            )}
          </>
        )}
      </span>
    </li>
  );
}

/**
 * Save as Recipe: the steps a page or a History entry ran, filled in with
 * their settings and a suggested name. Those that can't be in a recipe are
 * shown crossed out, with why, and left out. Saved, it says so; `after`
 * offers where to go next.
 */
export function SaveRecipeSheet({
  draft,
  tools,
  look,
  onClose,
  save = (recipe) => window.recipes.save(recipe),
  after,
}: {
  draft: Draft;
  tools: RecipeTools;
  look: ToolLook;
  onClose: () => void;
  save?: (recipe: PageRecipe) => Promise<PageAnswer>;
  /** What is offered once it is saved, beside Done. */
  after?: (saved: PageRecipe) => ReactNode;
}) {
  const [name, setName] = useState(draft.name);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(
    draft.problem?.message ?? null,
  );
  const [saved, setSaved] = useState<PageRecipe | null>(null);
  const nameId = useId();
  const trimmed = name.trim();
  const canSave = !!draft.recipe && trimmed.length > 0 && !busy;

  const submit = () => {
    if (!draft.recipe || !canSave) return;
    setBusy(true);
    setProblem(null);
    // A draft's results go where Settings says.
    save({ ...draft.recipe, name: trimmed, end: { save: 'settings' } })
      .then((answer) => {
        if (answer.ok) setSaved(answer.recipe);
        else setProblem(answer.problem.message);
      })
      .catch((error: unknown) =>
        setProblem(
          error instanceof Error ? error.message : 'It couldn’t be saved',
        ),
      )
      .finally(() => setBusy(false));
  };

  let number = 0;
  return (
    <Sheet title="Save as Recipe" onClose={onClose}>
      {saved ? (
        <>
          <p role="status" className="px-5 pt-1.5 text-[13px] text-ink-soft">
            “{saved.name}” is saved in your recipes.
          </p>
          <div className="flex justify-end gap-2 px-5 pt-5 pb-5">
            {after?.(saved)}
            <button type="button" onClick={onClose} className={mainButton}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="min-h-0 overflow-y-auto px-5">
            <label
              htmlFor={nameId}
              className="block pt-3 pb-1 text-[12px] font-semibold text-ink-soft"
            >
              Name
            </label>
            <input
              id={nameId}
              type="text"
              value={name}
              maxLength={MAX_RECIPE_NAME}
              onChange={(event) => setName(event.target.value)}
              className={fieldClass}
            />
            <p className="pt-4 text-[12px] font-semibold text-ink-soft">
              Steps
            </p>
            <ol aria-label="Steps" className="pb-1">
              {draft.steps.map((step, at) => (
                <StepLine
                  key={`${at}:${step.toolId}`}
                  number={step.left ? null : (number += 1)}
                  toolId={step.toolId}
                  look={look}
                  words={step.left ? '' : stepWords(tools, step)}
                  {...(step.left && { left: step.left })}
                />
              ))}
            </ol>
            <p className="text-[12px] text-ink-soft">
              Results are saved where Settings says.
            </p>
          </div>
          {problem && (
            <p role="alert" className="px-5 pt-3 text-[12px] text-brand-text">
              {problem}
            </p>
          )}
          <div className="flex justify-end gap-2 px-5 pt-5 pb-5">
            <button type="button" onClick={onClose} className={quietButton}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSave}
              aria-keyshortcuts="Enter"
              className={mainButton}
            >
              Save Recipe
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
