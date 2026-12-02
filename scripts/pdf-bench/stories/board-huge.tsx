// The Board with 5,000 pages, as the speed check scrolls through it: only
// the rows near the view are drawn.

import { BoardStory } from './board';

export default function Story() {
  return <BoardStory tokens={['huge-5000']} />;
}
