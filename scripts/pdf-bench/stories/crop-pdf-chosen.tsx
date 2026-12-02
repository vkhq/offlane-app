// Crop Pages cropping only the pages typed, "2-4, 9": four of Lease.pdf's
// twelve are laid on each other (see crop-pdf).
import { CropStory } from './crop-pdf';

export default function CropPdfChosen() {
  return <CropStory state={{ which: 'chosen', pages: '2-4, 9' }} />;
}
