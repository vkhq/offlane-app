// PDF to Images on its Desk: Lease.pdf's twelve pages, all ticked, with
// the format, the resolution and what the pictures will be beside them.
// pdf-to-images-some shows a few pages chosen by a typed range.

import PdfToImages from '../../../src/tools/pdf/pdf-to-images/page';
import { ToolStory } from './compress-tool';

export const picturesTool = {
  id: 'pdf-to-images',
  name: 'PDF to Images',
  description: 'Export every page of a PDF as an image.',
};

export default function PdfToImagesStory() {
  return (
    <ToolStory tool={picturesTool} Page={PdfToImages} tokens={['text-12']} />
  );
}
