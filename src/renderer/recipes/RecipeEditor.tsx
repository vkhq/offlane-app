import { type ComponentType, type ReactNode, useId, useState } from 'react';

import type { RecipeTools } from 'offlane-core/shared/recipes/check';
import {
  MAX_END_NAME,
  MAX_RECIPE_NAME,
  type RecipeProblem,
  type RecipeStep,
  type RecipeThen,
} from 'offlane-core/shared/recipes/types';
import {
  defaultValues,
  type OptionValues,
  type Options,
  parseValues,
  type SettingValue,
} from 'offlane-core/shared/tools';
import {
  addableTools,
  addStep,
  askableKeys,
  checkSteps,
  keptKind,
  moveStep,
  removeStep,
  setAsked,
  setEnd,
  setStepValue,
  setThen,
} from '../../shared/recipes/editor';
import type { PageRecipe } from '../../shared/recipes/ipc';
import { ChevronDown, ChevronLeft, X } from '../components/icons';
import { Row, Switch } from '../components/settingsParts';
import { rowAction } from './RecipeList';
import {
  fieldClass,
  mainButton,
  quietButton,
  type ToolLook,
} from './SaveRecipeSheet';

/**
 * The bar a step's options are set in: the app's own options bar, without
 * its button, as a tool's page shows it. Passed in, so the page's parts
 * render without the app's tool list behind it. It is always told the tool,
 * whose engines it lists.
 */
export type StepBar = ComponentType<{
  options: Options;
  values: OptionValues<Options>;
  onChange: (key: string, value: SettingValue) => void;
  toolId: string;
}>;

/** The tools Add a Step offers, under their groups' names. */
export type ToolChoice = { group: string; name: string; ids: string[] };

/** A step's small square button: Move Up, Move Down, Remove. */
const stepButton =
  'grid size-7 shrink-0 place-items-center rounded-lg text-ink-soft outline-none hover:bg-ink/5 hover:text-ink focus-visible:ring-3 focus-visible:ring-accent/50 disabled:opacity-30';

/** What a recipe does with its results, as the editor offers it. */
const THEN_WORDS: readonly [RecipeThen, string][] = [
  ['copy', 'Copy Them'],
  ['reveal', 'Show in Finder'],
  ['tray', 'Put on the Top-Edge Tray'],
];

/**
 * A step's options as the editor shows them: without those asked at each
 * run, which aren't set, and without any a recipe never keeps, so a PDF
 * tool's Password field is never offered.
 */
export function shownOptions(options: Options, step: RecipeStep): Options {
  const asked = new Set(step.ask ?? []);
  return Object.fromEntries(
    Object.entries(options).filter(
      ([key, setting]) => !asked.has(key) && keptKind(setting.kind),
    ),
  ) as Options;
}

/** A step's values as its options bar shows them: its own, and the
 *  defaults for the rest. */
export const stepValues = (options: Options, step: RecipeStep) =>
  parseValues(options, {
    ...defaultValues(options),
    ...step.values,
  }) as OptionValues<Options>;

/**
 * One step being made: its number, tool and the buttons that move or
 * remove it; its options in its tool's own bar; which options it asks for
 * at each run; and, when it doesn't fit, why, beside it. Dragged by its
 * head to another place; ⌥↑ and ⌥↓ move it too.
 */
function StepEditor({
  recipe,
  at,
  tools,
  look,
  problem,
  onChange,
  dragging,
  onDragFrom,
  Bar,
}: {
  recipe: PageRecipe;
  at: number;
  tools: RecipeTools;
  look: ToolLook;
  problem: string | null;
  onChange: (recipe: PageRecipe) => void;
  /** The step being dragged, if one is. */
  dragging: number | null;
  onDragFrom: (at: number | null) => void;
  Bar: StepBar;
}) {
  const step = recipe.steps[at];
  const tool = tools(step.toolId);
  const { name, icon: Icon } = look(step.toolId);
  const last = recipe.steps.length - 1;
  const asks = askableKeys(tools, step);
  const problemId = useId();
  const move = (to: number) => onChange(moveStep(recipe, at, to));
  return (
    <li
      aria-label={`Step ${at + 1}, ${name}`}
      aria-describedby={problem ? problemId : undefined}
      onDragOver={(event) => {
        if (dragging !== null) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (dragging !== null) move(dragging);
        onDragFrom(null);
      }}
      onKeyDown={(event) => {
        if (!event.altKey) return;
        if (event.key === 'ArrowUp' && at > 0) {
          event.preventDefault();
          move(at - 1);
        } else if (event.key === 'ArrowDown' && at < last) {
          event.preventDefault();
          move(at + 1);
        }
      }}
      className={`rounded-[22px] bg-group/60 p-3 ring-1 ring-inset ${
        problem ? 'ring-brand/40' : 'ring-transparent'
      } ${dragging === at ? 'opacity-50' : ''}`}
    >
      <div
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move';
          onDragFrom(at);
        }}
        onDragEnd={() => onDragFrom(null)}
        className="flex cursor-grab items-center gap-2.5 pb-2"
      >
        <span
          aria-hidden
          className="grid size-6 shrink-0 place-items-center rounded-full bg-canvas text-[12px] font-medium text-ink-soft tabular-nums"
        >
          {at + 1}
        </span>
        <Icon size={16} className="shrink-0 text-ink-soft" />
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
          {name}
        </span>
        <button
          type="button"
          aria-label={`Move ${name} Up`}
          aria-keyshortcuts="Alt+ArrowUp"
          disabled={at === 0}
          onClick={() => move(at - 1)}
          className={stepButton}
        >
          <ChevronDown size={14} className="rotate-180" />
        </button>
        <button
          type="button"
          aria-label={`Move ${name} Down`}
          aria-keyshortcuts="Alt+ArrowDown"
          disabled={at === last}
          onClick={() => move(at + 1)}
          className={stepButton}
        >
          <ChevronDown size={14} />
        </button>
        <button
          type="button"
          aria-label={`Remove ${name}`}
          onClick={() => onChange(removeStep(recipe, at))}
          className={stepButton}
        >
          <X size={13} />
        </button>
      </div>
      {tool && (
        <Bar
          options={shownOptions(tool.options, step)}
          values={stepValues(tool.options, step)}
          onChange={(key, value) =>
            onChange(setStepValue(recipe, at, key, value))
          }
          toolId={tool.id}
        />
      )}
      {asks.length > 0 && tool && (
        <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pt-2.5">
          <legend className="float-left pr-1 text-[12px] text-ink-soft">
            Ask each time:
          </legend>
          {asks.map((key) => (
            <label
              key={key}
              className="flex items-center gap-1.5 text-[12px] text-ink-soft"
            >
              <input
                type="checkbox"
                checked={(step.ask ?? []).includes(key)}
                onChange={(event) =>
                  onChange(setAsked(recipe, at, key, event.target.checked))
                }
                className="accent-accent"
              />
              {tool.options[key].label}
            </label>
          ))}
        </fieldset>
      )}
      {problem && (
        <p
          id={problemId}
          role="alert"
          className="px-1 pt-2 text-[12px] text-brand-text"
        >
          {problem}
        </p>
      )}
    </li>
  );
}

/** A kept recipe in Finder's right-click menu: whether it is, and the
 *  switch that puts it there or takes it out. */
export type FinderSwitch = {
  /** Null while it is asked for. */
  on: boolean | null;
  /** Why it couldn't be changed, when it couldn't. */
  note: string | null;
  onChange: (on: boolean) => void;
};

/**
 * Finder's right-click menu: a switch for a kept recipe, which the core
 * shows there by its id; one not kept yet has none to show.
 */
function FinderMenu({ finder }: { finder: FinderSwitch | null }) {
  const label = 'Show in Finder’s Menu';
  return (
    <section aria-label="Finder" className="pt-6">
      <h2 className="pb-2 text-[12px] font-semibold text-ink-soft">Finder</h2>
      <Row
        label={label}
        note={
          finder
            ? 'Right-click files in Finder, then choose it under Quick Actions.'
            : 'Save the recipe first.'
        }
      >
        <Switch
          label={label}
          checked={finder?.on === true}
          disabled={finder === null || finder.on === null}
          onChange={(on) => finder?.onChange(on)}
        />
      </Row>
      {finder?.note && (
        <p role="alert" className="pt-2 text-[12px] text-brand-text">
          {finder.note}
        </p>
      )}
    </section>
  );
}

/**
 * The Recipes page's editor: the recipe's name; its steps, each set with
 * its tool's own options bar, moved by dragging or with its buttons, and
 * removed; Add a Step, offering only the tools that take what the last
 * step makes; how it ends; then trying it on a file (`trial`) and saving
 * it. What doesn't fit is said beside the step it is about.
 */
export function RecipeEditor({
  recipe,
  changed,
  saving,
  problem,
  tools,
  look,
  choices,
  onChange,
  onSave,
  onBack,
  onDelete,
  onChooseFolder,
  finder = null,
  trial,
  Bar,
  settingsSave = null,
}: {
  recipe: PageRecipe;
  /** It differs from what is kept, or isn't kept yet. */
  changed: boolean;
  saving: boolean;
  /** Why the core refused it, when it did. */
  problem: RecipeProblem | null;
  tools: RecipeTools;
  look: ToolLook;
  choices: readonly ToolChoice[];
  onChange: (recipe: PageRecipe) => void;
  onSave: () => void;
  onBack: () => void;
  /** Offered once it is kept. */
  onDelete?: () => void;
  /** Asks for a folder for the results; it sets it, if one is chosen. */
  onChooseFolder: () => void;
  /** For a kept recipe: whether it shows in Finder's menu. */
  finder?: FinderSwitch | null;
  trial: ReactNode;
  Bar: StepBar;
  /** Where Settings saves every tool's results, where it is known: then
   *  results "where Settings says" are named as the Download Folder. */
  settingsSave?: 'folder' | 'beside' | null;
}) {
  const nameId = useId();
  const resultsName = useId();
  const [dragging, setDragging] = useState<number | null>(null);
  const local = checkSteps(recipe, tools);
  const shown = problem ?? (local.ok ? null : local.problem);
  const addable = new Set(
    addableTools(
      recipe,
      tools,
      choices.flatMap((choice) => choice.ids),
    ),
  );
  const { save } = recipe.end;
  const where = typeof save === 'string' ? save : 'folder';
  const nameMissing = recipe.name.trim() === '';
  const canSave =
    !saving && changed && !nameMissing && recipe.steps.length > 0 && local.ok;

  return (
    <form
      aria-label="Recipe"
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
        Recipes
      </button>
      <label
        htmlFor={nameId}
        className="block pt-5 pb-1 text-[12px] font-semibold text-ink-soft"
      >
        Name
      </label>
      <input
        id={nameId}
        type="text"
        value={recipe.name}
        maxLength={MAX_RECIPE_NAME}
        placeholder="Video for Email"
        onChange={(event) => onChange({ ...recipe, name: event.target.value })}
        className="h-10 w-full rounded-xl bg-group px-3 font-serif text-[22px] font-semibold outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50"
      />

      <h2 className="pt-6 pb-2 text-[12px] font-semibold text-ink-soft">
        Steps
      </h2>
      {shown?.step === null && (
        <p role="alert" className="pb-2 text-[12px] text-brand-text">
          {shown.message}
        </p>
      )}
      <ol aria-label="Steps" className="flex flex-col gap-2">
        {recipe.steps.map((step, at) => (
          <StepEditor
            key={`${at}:${step.toolId}`}
            recipe={recipe}
            at={at}
            tools={tools}
            look={look}
            problem={shown?.step === at + 1 ? shown.message : null}
            onChange={onChange}
            dragging={dragging}
            onDragFrom={setDragging}
            Bar={Bar}
          />
        ))}
      </ol>
      <select
        aria-label="Add a Step"
        value=""
        disabled={addable.size === 0}
        onChange={(event) => {
          if (event.target.value) {
            onChange(addStep(recipe, tools, event.target.value));
          }
        }}
        className="mt-2 h-9 w-full rounded-xl bg-group px-3 text-[13px] font-medium text-ink-soft outline-none focus:ring-3 focus:ring-accent/50 disabled:opacity-50"
      >
        <option value="">
          {recipe.steps.length === 0 ? 'Add the First Step…' : 'Add a Step…'}
        </option>
        {choices.map((choice) => {
          const ids = choice.ids.filter((id) => addable.has(id));
          if (ids.length === 0) return null;
          return (
            <optgroup key={choice.group} label={choice.name}>
              {ids.map((id) => (
                <option key={id} value={id}>
                  {look(id).name}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>

      <fieldset className="mt-6">
        <legend className="pb-2 text-[12px] font-semibold text-ink-soft">
          Results
        </legend>
        <div className="flex flex-col gap-1.5 text-[13px]">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={resultsName}
              checked={where === 'settings'}
              onChange={() => onChange(setEnd(recipe, { save: 'settings' }))}
              className="accent-accent"
            />
            {settingsSave === 'folder'
              ? 'In the Download Folder'
              : 'Where Settings Says'}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={resultsName}
              checked={where === 'beside'}
              onChange={() => onChange(setEnd(recipe, { save: 'beside' }))}
              className="accent-accent"
            />
            Beside Each Original
          </label>
          <div className="flex min-w-0 items-center gap-2">
            <label className="flex shrink-0 items-center gap-2">
              <input
                type="radio"
                name={resultsName}
                checked={where === 'folder'}
                onChange={onChooseFolder}
                className="accent-accent"
              />
              In a Folder
            </label>
            {typeof save === 'object' && (
              <span className="min-w-0 truncate text-ink-soft">
                {save.label}
              </span>
            )}
            <button
              type="button"
              onClick={onChooseFolder}
              className={rowAction}
            >
              Choose…
            </button>
          </div>
        </div>
        <label
          htmlFor={`${resultsName}-name`}
          className="block pt-3 pb-1 text-[12px] text-ink-soft"
        >
          Name Them
        </label>
        <input
          id={`${resultsName}-name`}
          type="text"
          value={recipe.end.name ?? ''}
          maxLength={MAX_END_NAME}
          placeholder="Keep Their Own Names"
          onChange={(event) =>
            onChange(
              setEnd(recipe, {
                name:
                  event.target.value === '' ? undefined : event.target.value,
              }),
            )
          }
          className={fieldClass}
        />
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-3 text-[13px]">
          {THEN_WORDS.map(([then, words]) => (
            <label key={then} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={(recipe.end.then ?? []).includes(then)}
                onChange={(event) =>
                  onChange(setThen(recipe, then, event.target.checked))
                }
                className="accent-accent"
              />
              {words}
            </label>
          ))}
        </div>
      </fieldset>

      <FinderMenu finder={finder} />

      {trial}

      <div className="flex items-center gap-2 pt-8">
        {onDelete && (
          <button type="button" onClick={onDelete} className={rowAction}>
            Delete Recipe
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onBack} className={quietButton}>
          {changed ? 'Cancel' : 'Done'}
        </button>
        <button type="submit" disabled={!canSave} className={mainButton}>
          {saving ? 'Saving…' : 'Save Recipe'}
        </button>
      </div>
    </form>
  );
}
