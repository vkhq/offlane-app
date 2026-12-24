import type { ComponentProps } from 'react';

import { useEngineOffers } from '../toolkit/engines';
import { OptionsBar } from '../toolkit/OptionsBar';
import { toolGroups } from '../tools';
import type { StepBar, ToolChoice } from './RecipeEditor';
import { RecipesPage } from './RecipesPage';
import { recipeTools, toolLook } from './SaveAsRecipe';

/** Add a Step's tools, under their groups, in the sidebar's order. */
const toolChoices: ToolChoice[] = toolGroups.map((group) => ({
  group: group.id,
  name: group.name,
  ids: group.tools.map((tool) => tool.id),
}));

/** A step's options in the app's own bar, with the engines its tool offers:
 *  those it has before it is given any file, as a recipe has none yet. */
export function StepOptions(props: ComponentProps<StepBar>) {
  const offers = useEngineOffers(props.toolId);
  return <OptionsBar {...props} engineOffers={offers} />;
}

/** The Recipes page, with Offlane's tools as the app knows them. */
export function RecipesRoute() {
  return (
    <RecipesPage
      tools={recipeTools}
      look={toolLook}
      choices={toolChoices}
      Bar={StepOptions}
    />
  );
}
