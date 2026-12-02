// Extract Text while the Mac is still being asked: the words alone, with
// the options there to set meanwhile.

import ExtractText from '../../../src/tools/text/extract-text/page';
import { MacStory } from './mac-reason';

/** The tool, as its manifest says (a manifest brings its banner, which
 *  the bench doesn't serve). */
const extractText = {
  id: 'extract-text',
  name: 'Extract Text',
  description: 'Read the text out of images and scanned PDFs.',
  needs: ['text' as const],
};

export default function MacReasonChecking() {
  return (
    <MacStory
      tool={extractText}
      Page={ExtractText}
      state={{ status: 'checking' }}
    />
  );
}
