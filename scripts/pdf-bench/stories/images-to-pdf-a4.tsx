// Images to PDF's pictures on A4, upright or on its side as each picture
// is, with a small margin, and a PDF for each.

import { PicturesStory } from './images-to-pdf';

export default function ImagesToPdfA4() {
  return (
    <PicturesStory
      values={{ pageSize: 'A4', margins: 'Small', each: true }}
    />
  );
}
