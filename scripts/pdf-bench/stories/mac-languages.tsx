// Translate on a Mac that can run it: From and To list the Mac's own
// languages, To starting at the person's own.

import Translate from '../../../src/tools/text/translate/page';
import { MacStory, madeUpMac } from './mac-reason';

/** The tool, as its manifest says (a manifest brings its banner, which
 *  the bench doesn't serve). */
const translate = {
  id: 'translate',
  name: 'Translate',
  description: 'Translate documents into another language.',
  needs: ['translation' as const],
};

export default function MacLanguages() {
  return <MacStory tool={translate} Page={Translate} state={madeUpMac()} />;
}
