// The Board with three pages, the middle one chosen.

import { BoardStory } from './board';

export default function Story() {
  return <BoardStory tokens={['text-3']} chosen={[2]} />;
}
