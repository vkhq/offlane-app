// The sheet for Mozilla's translation engine, over Translate.

import Page from '../../../src/tools/text/translate/page';
import { SheetStory } from './download-sheet';

const tool = {
  id: 'translate',
  name: 'Translate',
  description: 'Translate a document into another language.',
  needs: ['translation' as const],
};

export default function Story() {
  return (
    <SheetStory
      tool={tool}
      Page={Page}
      area="translation"
      id="mozilla-translation"
    />
  );
}
