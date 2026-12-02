// Crop Pages with pages of five sizes laid on each other by their top left
// corners, nothing cut yet (see crop-pdf).
import { CropStory } from './crop-pdf';

export default function CropPdfMixed() {
  return <CropStory token="mixed-sizes" />;
}
