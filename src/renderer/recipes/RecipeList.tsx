import type { RecipeSummary } from 'offlane-core/shared/recipes/types';
import { READY_RECIPES, type ReadyRecipe } from '../../shared/recipes/editor';
import { ArrowRight, ListOrdered, Plus } from '../components/icons';
import { quietButton, type ToolLook } from './SaveRecipeSheet';

/** A row's quiet action, beside its name. */
export const rowAction =
  'h-7 shrink-0 rounded-lg px-2.5 text-[12px] font-medium text-ink-soft outline-none hover:bg-ink/5 hover:text-ink focus-visible:ring-3 focus-visible:ring-accent/50';

/** A recipe's tools as one line: "Resize Images → Compress Images". */
export const toolsLine = (look: ToolLook, ids: readonly string[]) =>
  ids.map((id) => look(id).name).join(' → ');

/**
 * The Recipes page's list: the recipes kept, most used first, each with its
 * tools, how often it ran and why it can't run now, if it can't; then the
 * ready-made recipes to start from. Pressing a recipe opens it to change.
 */
export function RecipeList({
  recipes,
  look,
  note,
  onNew,
  onImport,
  onEdit,
  onExport,
  onDelete,
  onReady,
}: {
  /** Null while they are asked for. */
  recipes: RecipeSummary[] | null;
  look: ToolLook;
  /** What the last thing done came to, or why it couldn't be done. */
  note: string | null;
  onNew: () => void;
  onImport: () => void;
  onEdit: (id: string) => void;
  onExport: (id: string) => void;
  onDelete: (recipe: RecipeSummary) => void;
  onReady: (ready: ReadyRecipe) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4">
        <div className="min-w-0">
          <h1 className="font-serif text-[36px] leading-tight font-semibold tracking-[-0.02em]">
            Recipes
          </h1>
          <p className="pt-2 text-[14px] text-ink/70">
            Save a few steps once, then run them on any file.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={onImport} className={quietButton}>
            Import…
          </button>
          <button
            type="button"
            onClick={onNew}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-canvas outline-none focus-visible:ring-3 focus-visible:ring-accent/50"
          >
            <Plus size={14} />
            New Recipe
          </button>
        </div>
      </div>
      {note && (
        <p role="status" className="pb-2 text-[13px] text-ink-soft">
          {note}
        </p>
      )}

      {recipes === null ? null : recipes.length === 0 ? (
        <div className="flex flex-col items-center gap-1 pt-10 pb-6 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-canvas text-ink-soft ring-1 ring-feed-ring">
            <ListOrdered size={18} />
          </span>
          <p className="pt-3 text-[14px] font-medium">No recipes yet</p>
          <p className="text-ink-soft">
            Start from one below, or save what you did on a tool’s page.
          </p>
        </div>
      ) : (
        <ul
          aria-label="Your Recipes"
          className="-mx-2 flex flex-col gap-1 pt-2"
        >
          {recipes.map((recipe) => (
            <li
              key={recipe.id}
              className="group flex items-center gap-2 rounded-[18px] pr-2 hover:bg-ink/[0.035] focus-within:bg-ink/[0.035]"
            >
              <button
                type="button"
                onClick={() => onEdit(recipe.id)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-[18px] p-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-accent/50"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-group text-ink">
                  <ListOrdered size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium tracking-[-0.01em] text-feed-ink">
                    {recipe.name}
                  </span>
                  <span className="block truncate pt-0.5 text-[13px] text-feed-meta">
                    {toolsLine(look, recipe.tools)}
                    {recipe.used > 0 &&
                      ` · Run ${recipe.used === 1 ? 'once' : `${recipe.used} times`}`}
                  </span>
                  {recipe.problem && (
                    <span className="block pt-0.5 text-[12px] text-brand-text">
                      Can’t run now. {recipe.problem.message}.
                    </span>
                  )}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Export ${recipe.name}`}
                onClick={() => onExport(recipe.id)}
                className={rowAction}
              >
                Export…
              </button>
              <button
                type="button"
                aria-label={`Delete ${recipe.name}`}
                onClick={() => onDelete(recipe)}
                className={rowAction}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <h2 className="pt-10 pb-3 text-[13px] leading-5 font-medium text-feed-heading uppercase">
        Start From
      </h2>
      <ul aria-label="Ready-Made Recipes" className="grid grid-cols-2 gap-2">
        {READY_RECIPES.map((ready) => (
          <li key={ready.key}>
            <button
              type="button"
              onClick={() => onReady(ready)}
              className="flex w-full items-center gap-3 rounded-2xl bg-group/70 p-3 text-left outline-none hover:bg-group focus-visible:ring-3 focus-visible:ring-accent/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">
                  {ready.recipe.name}
                </span>
                <span className="block truncate text-[12px] text-ink-soft">
                  {ready.about}
                </span>
              </span>
              <ArrowRight size={13} className="shrink-0 text-ink-faint" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
