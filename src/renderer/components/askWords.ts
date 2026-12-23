// The questions asked before something is forgotten or deleted for good,
// apart from the pages that ask them so the unit tests load them without
// one. None can be undone, so in each Return and Space press Cancel.

const CANCEL = { keep: 'Cancel', focus: 'keep' } as const;

/** Before History is cleared: only what it lists is forgotten. */
export const CLEAR_HISTORY_ASK = {
  title: 'Clear History?',
  body: 'Your files stay where they are. This can’t be undone.',
  confirm: 'Clear History',
  ...CANCEL,
} as const;

/** Before a folder rule is deleted: what it did stays, with Undo. */
export const deleteRuleAsk = (folder: string) => ({
  title: `Delete the Rule for ${folder}?`,
  body: 'It stops watching the folder. What it did stays listed, with Undo.',
  confirm: 'Delete',
  ...CANCEL,
});

/** Before a recipe is deleted: what it made stays. */
export const deleteRecipeAsk = (name: string) => ({
  title: `Delete “${name}”?`,
  body: 'It can’t be brought back, and any folder rule that runs it turns off. Files it made are kept.',
  confirm: 'Delete',
  ...CANCEL,
});

/** Before one of the person's own colour schemes is removed. It is the one
 *  in use, as only that one can be. */
export const removeSchemeAsk = (name: string) => ({
  title: `Remove “${name}”?`,
  body: 'It can’t be brought back. The launcher goes back to Offlane’s own colours.',
  confirm: 'Remove',
  ...CANCEL,
});

/** Before the launcher forgets what it learnt. */
export const RESET_LEARNING_ASK = {
  title: 'Reset Learning?',
  body: 'The launcher forgets which tools and commands you use most, what you type to find them, and Calculator History. They can’t be brought back.',
  confirm: 'Reset',
  ...CANCEL,
} as const;
