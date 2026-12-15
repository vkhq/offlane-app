// What a tool's runs are doing, in words: kept with the tools' contract in
// src/shared, as main says the same of runs started from the launcher.
import type { FileKind } from 'offlane-core/shared/fileKinds';

export {
  countedAction,
  madeLabel,
  pastTense,
  progressive,
} from 'offlane-core/shared/verbs';

/**
 * A kind as the words above count it. They have none for documents yet, so
 * a document is counted as a file: "3 Files Saved", never a label with a
 * word missing.
 */
export const wordedKind = (kind: FileKind): Exclude<FileKind, 'document'> =>
  kind === 'document' ? 'file' : kind;
