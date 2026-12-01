// Looking closely at a page of mixed sizes that has been turned on the
// Board and is selected: the box takes the turned shape, and the
// selection reads in words as well as colour.

import { CloserStory } from './closer';

export default function CloserTurned() {
  return <CloserStory token="mixed-sizes" look={2} chosen={[2]} turns={[2]} />;
}
