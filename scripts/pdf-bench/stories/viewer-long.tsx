// The Viewer on a PDF of 500 pages, opened where a tab left it: page 250,
// at 150%, without the column of thumbnails.

import { ViewerStory } from './viewer';

export default function Story() {
  return (
    <ViewerStory
      tokens={['huge-500']}
      saved={{ zoom: 1.5, place: { page: 249, y: -0.5, x: 0.5 }, strip: false }}
    />
  );
}
