import { useState } from 'react';
import { createPortal } from 'react-dom';

import { catalog } from 'offlane-core/shared';
import type { SettingValue } from 'offlane-core/shared/tools';
import {
  type Draft,
  recipeDraft,
  workFromState,
  workLine,
} from '../../shared/recipes/draft';
import { recipeToolsOf } from '../../shared/recipes/tools';
import { Save, WandSparkles } from '../components/icons';
import { useSteps } from '../toolkit/steps';
import { smallButton } from '../toolkit/styles';
import { tools } from '../tools';
import { SaveRecipeSheet, type ToolLook } from './SaveRecipeSheet';

/** Every tool, as a recipe knows it, from the core's catalogue. */
export const recipeTools = recipeToolsOf(catalog);

/** A step's tool as the app draws it; one no longer here by its id. */
export const toolLook: ToolLook = (toolId) => {
  const tool = tools.find((one) => one.id === toolId);
  return tool
    ? { name: tool.name, icon: tool.icon }
    : { name: toolId, icon: WandSparkles };
};

const nameOf = (toolId: string) => toolLook(toolId).name;

/**
 * Save as Recipe on a tool page, beside Change It and Start Over: shown
 * once the page has run two steps or more in a line, its own tool and a
 * step below it. It opens the sheet with them filled in. The sheet is drawn
 * over the whole window, not on the canvas, which moves.
 */
export function SaveAsRecipe({
  toolId,
  values,
  ran,
}: {
  toolId: string;
  values: Record<string, SettingValue>;
  /** The page's own tool has run. */
  ran: boolean;
}) {
  const steps = useSteps();
  const [draft, setDraft] = useState<Draft | null>(null);
  const line = workLine({
    toolId,
    values,
    ran,
    steps: (steps?.steps ?? []).map((step) => ({
      id: step.id,
      parent: step.parent,
      toolId: step.toolId,
      values: step.values,
      ran: step.jobIds.length > 0,
    })),
  });
  if (line.length < 2) return null;
  return (
    <>
      <button
        type="button"
        title="Save these steps to run again on other files"
        onClick={() => setDraft(recipeDraft(line, recipeTools, nameOf))}
        className={smallButton}
      >
        <Save size={12} />
        Save as Recipe
      </button>
      {draft &&
        createPortal(
          <SaveRecipeSheet
            draft={draft}
            tools={recipeTools}
            look={toolLook}
            onClose={() => setDraft(null)}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * Save as Recipe for a session History kept: what its page did, read from
 * the session as untrusted, as a draft; null when it ran nothing.
 */
export async function draftOfSession(id: string): Promise<Draft | null> {
  const session = await window.sessions.get(id);
  if (!session) return null;
  let state: unknown;
  try {
    state = JSON.parse(session.state);
  } catch {
    return null;
  }
  const line = workLine(workFromState(session.toolId, state));
  return line.length > 0 ? recipeDraft(line, recipeTools, nameOf) : null;
}

/** The sheet for a History entry's draft, over the whole window. */
export function SessionRecipeSheet({
  draft,
  onClose,
}: {
  draft: Draft;
  onClose: () => void;
}) {
  return createPortal(
    <SaveRecipeSheet
      draft={draft}
      tools={recipeTools}
      look={toolLook}
      onClose={onClose}
    />,
    document.body,
  );
}
