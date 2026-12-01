// The Board with a single page: no Remove, as a save needs one page.

import { BoardStory } from './board';

export default function Story() {
  return <BoardStory tokens={['text-3']} only={1} />;
}
