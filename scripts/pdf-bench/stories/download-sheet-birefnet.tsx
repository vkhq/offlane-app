// The sheet for BiRefNet Lite, over Remove Background: ONNX Runtime and the
// model. The page has no picture, whose preview the bench can't make.

import Page from '../../../src/tools/images/remove-background/page';
import { SheetStory } from './download-sheet';

const tool = {
  id: 'remove-background',
  name: 'Remove Background',
  description: 'Cut the subject out of a photo.',
  needs: ['subject' as const],
};

export default function Story() {
  return (
    <SheetStory
      tool={tool}
      Page={Page}
      area="subject"
      id="birefnet-lite"
      files={[]}
    />
  );
}
