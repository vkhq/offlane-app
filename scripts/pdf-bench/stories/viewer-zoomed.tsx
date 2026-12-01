// The Viewer at 300%, wider than the window, scrolled into the second
// page: past the largest picture there is, the largest is shown scaled.

import { ViewerStory } from './viewer';

export default function Story() {
  return (
    <ViewerStory
      tokens={['text-3']}
      saved={{ zoom: 3, place: { page: 1, y: 0.05, x: 0.3 }, strip: true }}
    />
  );
}
