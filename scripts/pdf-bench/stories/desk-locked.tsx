// A locked PDF: its first page's place holds a lock, a password field and
// Unlock. The bench's password is "Bench Password".

import { DeskStory } from './desk';

export default function Story() {
  return <DeskStory tokens={['locked']} />;
}
