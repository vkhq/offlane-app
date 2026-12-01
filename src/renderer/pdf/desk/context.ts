// What the parts of a Desk's panel share with the Desk around them: its
// files, and where its panel is. Kept apart from Desk.tsx so the panel's
// parts and the frame can import it without importing each other.

import { createContext, useContext } from 'react';

import type { Documents } from './useDocuments';

export interface DeskShared {
  documents: Documents;
  /** Whether the panel sits beside the work or is drawn out over it. */
  mode: 'side' | 'drawer';
  /** Opens the tool that can split the work, with these files. */
  onSplit: () => void;
}

export const DeskContext = createContext<DeskShared | null>(null);

/** The Desk a panel part is in; a part used outside a Desk is a mistake
 *  in the tool, so it is said plainly. */
export function useDesk(): DeskShared {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error('A Desk’s panel part is used outside a Desk.');
  return desk;
}
