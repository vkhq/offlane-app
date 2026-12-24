import { useCallback, useEffect, useRef, useState } from 'react';

import type { RecipeTools } from 'offlane-core/shared/recipes/check';
import type {
  RecipeProblem,
  RecipeSummary,
  Values,
} from 'offlane-core/shared/recipes/types';
import {
  blankRecipe,
  type ReadyRecipe,
  sameRecipe,
} from '../../shared/recipes/editor';
import type { PageRecipe, RecipeRunPage } from '../../shared/recipes/ipc';
import { runUndoWords } from '../../shared/recipes/words';
import { savesToLine } from '../../shared/savesTo';
import { deleteRecipeAsk } from '../components/askWords';
import { AskOver } from '../components/StopRunsDialog';
import { onBack } from '../settingsModal';
import { useTabRequest, useTabScroll, useTabState } from '../tabState';
import { FolderRulesTab, type RuleEditing } from './FolderRules';
import { RecipeEditor, type StepBar, type ToolChoice } from './RecipeEditor';
import { RecipeList } from './RecipeList';
import { followSettingsSave, type SettingsSave } from './settingsSave';
import type { ToolLook } from './SaveRecipeSheet';
import { TryRecipe } from './TryRecipe';

/** A recipe being made: as it is now, and as it was kept (null for one
 *  not kept yet). `at` tells one opened from the next, so an answer about
 *  it never lands in another. */
type Editing = { at: string; recipe: PageRecipe; kept: PageRecipe | null };

/** How many runs' latest word is kept: more than are tried at once. */
const LATELY = 8;

/** Words for an error, as the page shows them. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : 'That didn’t work. Try again.';

/** The Recipes page's two parts. */
type PageTab = 'recipes' | 'rules';

const TABS: readonly [PageTab, string][] = [
  ['recipes', 'Recipes'],
  ['rules', 'Folder Rules'],
];

/** The Recipes page's tabs: its recipes, and the folder rules that run
 *  them. ← and → move between them. */
function PageTabs({
  tab,
  onTab,
}: {
  tab: PageTab;
  onTab: (tab: PageTab) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Recipes Page"
      className="mb-6 flex w-fit gap-0.5 rounded-lg bg-group p-0.5"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const at = TABS.findIndex(([one]) => one === tab);
        const next =
          TABS[
            (at + (event.key === 'ArrowRight' ? 1 : -1) + TABS.length) %
              TABS.length
          ][0];
        onTab(next);
        event.currentTarget
          .querySelector<HTMLElement>(`[data-tab="${next}"]`)
          ?.focus();
      }}
    >
      {TABS.map(([one, words]) => (
        <button
          key={one}
          type="button"
          role="tab"
          data-tab={one}
          aria-selected={tab === one}
          tabIndex={tab === one ? 0 : -1}
          onClick={() => onTab(one)}
          className={`h-7 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-accent/50 ${
            tab === one ? 'bg-raised text-ink shadow-float' : 'text-ink-soft'
          }`}
        >
          {words}
        </button>
      ))}
    </div>
  );
}

/**
 * The Recipes page: the recipes kept, and the ready-made ones to start
 * from; pressing one opens it in the editor, to change, try on a file and
 * save. What is being made is kept with the tab, so it is still there
 * after switching tabs. Everything is the core's to keep and run; the page
 * holds no path, only names and the tokens main gives it.
 */
export function RecipesPage({
  tools,
  look,
  choices,
  Bar,
}: {
  tools: RecipeTools;
  look: ToolLook;
  choices: readonly ToolChoice[];
  Bar: StepBar;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useTabScroll(scroller);
  const [recipes, setRecipes] = useState<RecipeSummary[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useTabState<Editing | null>('editing', null);
  const [tab, setTab] = useTabState<PageTab>('tab', 'recipes');
  const [ruleEditing, setRuleEditing] = useTabState<RuleEditing | null>(
    'ruleEditing',
    null,
  );
  // What is said of the recipe, and the run it is tried with, are kept with
  // the tab too, as either may come once another tab is showing.
  const [problem, setProblem] = useTabState<RecipeProblem | null>(
    'view:problem',
    null,
  );
  const [saving, askSave] = useTabRequest('save-recipe');
  /** What was last asked for here, a recipe or a try: an older answer
   *  never takes the place of what was opened since. */
  const [, ask] = useTabRequest('recipe');
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [run, setRun] = useTabState<RecipeRunPage | null>('view:run', null);
  const [asked, setAsked] = useTabState<(Values | null)[]>('view:values', []);
  const [tryNote, setTryNote] = useTabState<string | null>(
    'view:try-note',
    null,
  );
  // The recipes in Finder's right-click menu, by id; null until known.
  const [inFinder, setInFinder] = useState<ReadonlySet<string> | null>(null);
  const [finderNote, setFinderNote] = useState<string | null>(null);
  // Where Settings › Launcher saves every tool's results, so the editor
  // can name the Download Folder where that is where they go: followed
  // while the page is open, as it may change, or be answered only once the
  // launcher has started; null until known or where there is no launcher.
  // Followed afresh, and so asked at once, as the editor opens: while the
  // native launcher is in use the core tells it, not this page, that the
  // settings changed, so a page drawn before main could answer would
  // otherwise wait for the window to be left and come back to.
  const [settingsSave, setSettingsSave] = useState<SettingsSave>(null);
  const editorOpen = editing !== null;
  useEffect(
    () =>
      followSettingsSave(
        {
          ...(window.launcherSettings && {
            get: window.launcherSettings.get,
          }),
          ...(window.fileSearch && { onChanged: window.fileSearch.onChanged }),
          onBack,
        },
        setSettingsSave,
      ),
    [editorOpen],
  );

  const reloadFinder = useCallback(() => {
    window.recipes
      .finder()
      .then(({ ids }) => setInFinder(new Set(ids)))
      .catch((error: unknown) => setFinderNote(wordsOf(error)));
  }, []);
  const reload = useCallback(() => {
    window.recipes
      .list()
      .then(({ recipes: kept }) => setRecipes(kept))
      .catch((error: unknown) => setNote(wordsOf(error)));
    reloadFinder();
  }, [reloadFinder]);
  useEffect(reload, [reload]);
  // The latest word of each run lately told, so a run that moves on, or
  // ends, before its start is answered here is shown as it now stands.
  const told = useRef(new Map<string, RecipeRunPage>());
  // The run tried here, as it moves on.
  useEffect(
    () =>
      window.recipes.onRun((now) => {
        told.current.delete(now.id);
        told.current.set(now.id, now);
        for (const id of told.current.keys()) {
          if (told.current.size <= LATELY) break;
          told.current.delete(id);
        }
        setRun((shown) => (shown?.id === now.id ? now : shown));
      }),
    [setRun],
  );
  // It may have moved on while another tab was showing, or before its start
  // was answered: asked as this one comes back, and as one starts.
  const back = useRef(run?.id);
  const going = run?.state === 'running' ? run.id : null;
  useEffect(() => {
    if (going === null) return;
    window.recipes
      .runs()
      .then(({ runs }) =>
        setRun((shown) => {
          if (shown?.id !== going) return shown;
          const now =
            told.current.get(going) ?? runs.find(({ id }) => id === going);
          // One come back to that the core no longer has isn't under way.
          return now ?? (back.current === going ? null : shown);
        }),
      )
      .catch((error: unknown) => setTryNote(wordsOf(error)));
  }, [going, setRun, setTryNote]);

  const open = (recipe: PageRecipe, kept: PageRecipe | null) => {
    // Whatever was asked before this is no longer wanted.
    ask().done();
    askSave().done();
    setEditing({ at: crypto.randomUUID(), recipe, kept });
    setChosen(null);
    setProblem(null);
    setRun(null);
    setAsked([]);
    setTryNote(null);
    setNote(null);
    setFinderNote(null);
  };
  const close = () => {
    ask().done();
    setEditing(null);
    setProblem(null);
    reload();
  };
  const changed =
    !!editing && (!editing.kept || !sameRecipe(editing.recipe, editing.kept));

  // The files chosen to try the recipe on, held until Try: where a run on
  // them would save its results is said first, as the core answers by the
  // recipe's own Results choice. Not said for changes not yet saved, as
  // the core knows only the recipe as it is kept.
  const [chosen, setChosen] = useState<File[] | null>(null);
  const [savesTo, setSavesTo] = useState<string | null>(null);
  const [askedAgain, setAskedAgain] = useState(0);
  useEffect(() => onBack(() => setAskedAgain((count) => count + 1)), []);
  const keptId = editing?.kept?.id ?? null;
  const keptEnd = editing?.kept ? JSON.stringify(editing.kept.end) : null;
  useEffect(() => {
    if (!chosen || chosen.length === 0 || !keptId || changed) {
      setSavesTo(null);
      return;
    }
    let current = true;
    window.recipes
      .saveTargets(keptId, chosen)
      .then((targets) => {
        if (current) setSavesTo(savesToLine(targets));
      })
      .catch(() => {
        // Not known, so nothing is said: never a place that may be wrong.
        if (current) setSavesTo(null);
      });
    return () => {
      current = false;
    };
  }, [chosen, keptId, keptEnd, changed, askedAgain]);

  /** Keeps the recipe being made; the kept one, or null if refused. */
  const save = async (): Promise<PageRecipe | null> => {
    if (!editing) return null;
    const saved = askSave();
    setProblem(null);
    try {
      const answer = await window.recipes.save({
        ...editing.recipe,
        name: editing.recipe.name.trim(),
      });
      if (!saved.latest()) return null;
      if (!answer.ok) {
        setProblem(answer.problem);
        return null;
      }
      const kept = answer.recipe;
      setEditing((now) => {
        if (now?.at !== editing.at) return now;
        // Changed while it was being saved: the changes stay, unsaved.
        const recipe =
          now.recipe === editing.recipe ? kept : { ...now.recipe, id: kept.id };
        return { ...now, recipe, kept };
      });
      // Closed meanwhile, the list is what shows it.
      reload();
      return kept;
    } catch (error) {
      if (saved.latest()) setProblem({ step: null, message: wordsOf(error) });
      return null;
    } finally {
      saved.done();
    }
  };

  const tryOn = async (files: File[]) => {
    setTryNote(null);
    setChosen(null);
    const tried = ask();
    const kept = changed ? await save() : editing?.kept;
    if (!kept || !tried.latest()) return;
    const steps = kept.steps.map((step, at) =>
      step.ask?.length ? (asked[at] ?? {}) : null,
    );
    window.recipes
      .run(kept.id, files, steps)
      .then((started) => {
        if (tried.latest()) setRun(told.current.get(started.id) ?? started);
      })
      .catch((error: unknown) => {
        if (tried.latest()) setTryNote(wordsOf(error));
      });
  };

  const view =
    tab === 'rules' ? (
      <FolderRulesTab
        recipes={recipes ?? []}
        editing={ruleEditing}
        setEditing={setRuleEditing}
      />
    ) : editing ? (
      <RecipeEditor
        recipe={editing.recipe}
        changed={changed}
        saving={saving}
        problem={problem}
        tools={tools}
        look={look}
        choices={choices}
        Bar={Bar}
        settingsSave={settingsSave}
        onChange={(recipe) => {
          setEditing({ ...editing, recipe });
          setProblem(null);
        }}
        onSave={() => void save()}
        onBack={close}
        {...(editing.kept && {
          onDelete: () => {
            if (editing.kept) {
              setDeleting({ id: editing.kept.id, name: editing.kept.name });
            }
          },
        })}
        finder={
          editing.kept
            ? {
                on: inFinder?.has(editing.kept.id) ?? null,
                note: finderNote,
                onChange: (on) => {
                  const id = editing.kept?.id;
                  if (!id) return;
                  setFinderNote(null);
                  window.recipes
                    .setFinder(id, on)
                    .catch((error: unknown) => setFinderNote(wordsOf(error)))
                    .finally(reloadFinder);
                },
              }
            : null
        }
        onChooseFolder={() => {
          window.recipes
            .chooseFolder()
            .then((folder) => {
              if (folder) {
                setEditing((now) =>
                  now?.at === editing.at
                    ? {
                        ...now,
                        recipe: {
                          ...now.recipe,
                          end: { ...now.recipe.end, save: folder },
                        },
                      }
                    : now,
                );
              }
            })
            .catch((error: unknown) =>
              setProblem({ step: null, message: wordsOf(error) }),
            );
        }}
        trial={
          <TryRecipe
            Bar={Bar}
            recipe={editing.recipe}
            changed={changed}
            tools={tools}
            look={look}
            run={run}
            asked={asked}
            note={tryNote}
            onAsk={(at, key, value) =>
              setAsked((now) => {
                const next = [...now];
                next[at] = { ...next[at], [key]: value };
                return next;
              })
            }
            chosen={chosen}
            savesTo={savesTo}
            onChoose={(files) => {
              setTryNote(null);
              setChosen(files);
            }}
            onTry={() => {
              if (chosen) void tryOn(chosen);
            }}
            onCancel={() => {
              if (run) {
                window.recipes
                  .cancelRun(run.id)
                  .catch((error: unknown) => setTryNote(wordsOf(error)));
              }
            }}
            onUndo={() => {
              if (!run) return;
              window.recipes
                .undoRun(run.id)
                .then((said) => {
                  setTryNote(runUndoWords(said));
                  // Not another tried since.
                  setRun((shown) => (shown?.id === run.id ? null : shown));
                })
                .catch((error: unknown) => setTryNote(wordsOf(error)));
            }}
            onReveal={() => {
              if (run) {
                window.recipes
                  .revealRun(run.id)
                  .catch((error: unknown) => setTryNote(wordsOf(error)));
              }
            }}
          />
        }
      />
    ) : (
      <RecipeList
        recipes={recipes}
        look={look}
        note={note}
        onNew={() => open(blankRecipe(), null)}
        onImport={() => {
          const wanted = ask();
          window.recipes
            .importFile()
            .then((read) => {
              if (!read || !wanted.latest()) return;
              if (!read.ok) {
                setNote(`That recipe can’t be used. ${read.problem.message}.`);
                return;
              }
              // Shown before it is kept: nothing is saved until Save.
              open(read.recipe, null);
              // Said in the editor, which is what shows now.
              if (read.dropped) {
                setProblem({
                  step: null,
                  message:
                    'The folder it saved in was left out; its results go where Settings says',
                });
              }
            })
            .catch((error: unknown) => setNote(wordsOf(error)));
        }}
        onEdit={(id) => {
          const wanted = ask();
          window.recipes
            .get(id)
            .then(({ recipe, problem: now }) => {
              if (!wanted.latest()) return;
              open(recipe, recipe);
              setProblem(now);
            })
            .catch((error: unknown) => setNote(wordsOf(error)));
        }}
        onExport={(id) => {
          window.recipes
            .exportFile(id)
            .then(({ name }) =>
              setNote(`Saved as “${name}” in your Download Folder.`),
            )
            .catch((error: unknown) => setNote(wordsOf(error)));
        }}
        onDelete={setDeleting}
        onReady={(ready: ReadyRecipe) => open(ready.recipe, null)}
      />
    );

  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      <div
        ref={scroller}
        className="relative flex-1 overflow-y-auto mask-[linear-gradient(to_bottom,#000_calc(100%-8rem),transparent)]"
      >
        <div className="mx-auto w-full max-w-180 px-10 pt-16 pb-40">
          {!(tab === 'recipes' ? editing : ruleEditing) && (
            <PageTabs
              tab={tab}
              onTab={(next) => {
                setTab(next);
                if (next === 'rules') reload();
              }}
            />
          )}
          {view}
        </div>
      </div>
      {deleting && (
        <AskOver
          {...deleteRecipeAsk(deleting.name)}
          onConfirm={() => {
            const { id } = deleting;
            setDeleting(null);
            window.recipes
              .remove(id)
              .then(() => {
                setEditing((now) => (now?.kept?.id === id ? null : now));
                reload();
              })
              .catch((error: unknown) => setNote(wordsOf(error)));
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </main>
  );
}
