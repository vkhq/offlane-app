// The language sheet for Tesseract, over Extract Text, with English and
// French downloaded: the person's own languages first, then the rest by
// name, each with its size, and a tick for those on this Mac.

import Page from '../../../src/tools/text/extract-text/page';
import { SheetStory } from './download-sheet';

const tool = {
  id: 'extract-text',
  name: 'Extract Text',
  description: 'Copy the words out of pictures and scans.',
  needs: ['text' as const],
};

export default function Story() {
  return (
    <SheetStory
      tool={tool}
      Page={Page}
      area="text"
      id="tesseract"
      languages
      installed={['tesseract', 'tessdata-fast-eng', 'tessdata-fast-fra']}
    />
  );
}
