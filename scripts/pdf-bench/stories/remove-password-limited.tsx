// Remove Password with a PDF anyone can open that only limits printing,
// copying and changing: the owner password, or a tick that it is the
// person's to change, lifts them. Ticked here.

import { RemovePasswordStory } from './remove-password';

export default function Story() {
  return <RemovePasswordStory tokens={['limited']} mine />;
}
