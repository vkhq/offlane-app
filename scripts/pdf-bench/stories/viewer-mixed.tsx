// The Viewer over pages of every shape from three files: odd sizes, a till
// receipt, pages the file turns, and pages numbered by the file (i, ii),
// fitted so a whole page is in view.

import { ViewerStory } from './viewer';

export default function Story() {
  return (
    <ViewerStory
      tokens={['mixed-sizes', 'turned', 'labelled']}
      saved={{ zoom: 'page', place: { page: 0, y: -1, x: 0.5 }, strip: true }}
    />
  );
}
