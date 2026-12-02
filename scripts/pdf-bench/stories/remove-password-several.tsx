// Remove Password with several files: one locked, one with only limits and
// one with nothing to remove. One password is typed for them all, and the
// card lists how each stands. As after a press whose password didn't open
// the locked one.

import { RemovePasswordStory } from './remove-password';

export default function Story() {
  return (
    <RemovePasswordStory
      tokens={['locked', 'limited', 'text-3']}
      typed="not it"
      said="That password didn’t open Locked.pdf."
    />
  );
}
