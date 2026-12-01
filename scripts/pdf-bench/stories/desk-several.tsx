// Several files on one Desk, as Merge has: two open, one locked and one
// that isn't a PDF. The locked and failed ones wait above the work, which
// shows the pages of those that opened.

import { DeskStory } from './desk';

export default function Story() {
  return (
    <DeskStory
      several
      tokens={['text-3', 'locked', 'not-pdf', 'mixed-sizes']}
    />
  );
}
