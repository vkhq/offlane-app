// What the parts of a Desk's panel share with the Desk around them: its
// files, and where its panel is. Kept apart from Desk.tsx so the panel's
// parts and the frame can import it without importing each other.

import { createContext, useContext } from 'react';

import type { FileKind } from 'offlane-core/shared/fileKinds';
import type { Documents } from './useDocuments';

/** A tool that can work on what a run made next. */
export interface NextTool {
  id: string;
  name: string;
}

export interface DeskShared {
  /** The tool the Desk is for. */
  toolId: string;
  documents: Documents;
  /** What the Desk takes: PDFs, or pictures. */
  kind: 'pdf' | 'image';
  /** Whether the panel sits beside the work or is drawn out over it. */
  mode: 'side' | 'drawer';
  /** The tool unlocks locked files itself (see DeskProps). */
  takesLocked: boolean;
  /** Opens the tool that can split the work, with these files. */
  onSplit: () => void;
  /** Asks for a file to put in place of the file `key`, or with null for
   *  files to add. */
  choose: (key: string | null) => void;
  /** The tools that take files of `kind`, for What's Next?: only the app,
   *  knowing every tool, can say; none on the bench. */
  nextTools: (kind: FileKind) => NextTool[];
}

export const DeskContext = createContext<DeskShared | null>(null);

/** The Desk a panel part is in; a part used outside a Desk is a mistake
 *  in the tool, so it is said plainly. */
export function useDesk(): DeskShared {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error('A Desk’s panel part is used outside a Desk.');
  return desk;
}
