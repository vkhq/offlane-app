// A file still opening: grey pages where its pages will be. The bench is
// made to never answer, so the story stays here.

import { DeskStory } from './desk';

export default function Story() {
  return (
    <DeskStory
      tokens={['text-12']}
      patch={() => ({ open: () => new Promise(() => {}) })}
    />
  );
}
