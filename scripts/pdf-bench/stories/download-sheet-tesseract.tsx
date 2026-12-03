// The sheet for Tesseract, over Extract Text: the program and its English file.

import Page from '../../../src/tools/text/extract-text/page';
import { SheetStory } from './download-sheet';

const tool = {
  id: 'extract-text',
  name: 'Extract Text',
  description: 'Copy the words out of pictures and scans.',
  needs: ['text' as const],
};

export default function Story() {
  return <SheetStory tool={tool} Page={Page} area="text" id="tesseract" />;
}
