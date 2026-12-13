import { OptionsBar } from '../toolkit/OptionsBar';
import { toolGroups } from '../tools';
import type { ToolChoice } from './RecipeEditor';
import { RecipesPage } from './RecipesPage';
import { recipeTools, toolLook } from './SaveAsRecipe';

/** Add a Step's tools, under their groups, in the sidebar's order. */
const toolChoices: ToolChoice[] = toolGroups.map((group) => ({
  group: group.id,
  name: group.name,
  ids: group.tools.map((tool) => tool.id),
}));

/** The Recipes page, with Offlane's tools as the app knows them. */
export function RecipesRoute() {
  return (
    <RecipesPage
      tools={recipeTools}
      look={toolLook}
      choices={toolChoices}
      Bar={OptionsBar}
    />
  );
}
