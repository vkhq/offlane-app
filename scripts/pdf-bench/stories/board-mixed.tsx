// The Board with pages of every shape from three files: odd sizes, a till
// receipt, pages the file turns, and pages numbered by the file (i, ii).

import { BoardStory } from './board';

export default function Story() {
  return (
    <BoardStory
      tokens={['mixed-sizes', 'turned', 'labelled']}
      chosen={[2, 7]}
    />
  );
}
