// Transcribe on a Mac too old for it, before anything is added: the reason
// shows under the drop zone, so it is known before files are chosen.

import Transcribe from '../../../src/tools/text/transcribe/page';
import { MacStory, madeUpMac } from './mac-reason';

/** The tool, as its manifest says (a manifest brings its banner, which
 *  the bench doesn't serve). */
const transcribe = {
  id: 'transcribe',
  name: 'Transcribe',
  description: 'Turn speech in audio or video into text.',
  needs: ['speech' as const],
};

export default function MacReasonOld() {
  return (
    <MacStory
      tool={transcribe}
      Page={Transcribe}
      files={[]}
      state={madeUpMac((c) => {
        c.macos = '15.5';
        c.speech.available = false;
      })}
    />
  );
}
