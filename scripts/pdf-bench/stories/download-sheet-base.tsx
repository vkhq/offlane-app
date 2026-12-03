// The sheet for Whisper Base, with whisper.cpp already downloaded for Whisper Small: only the model is listed.

import Page from '../../../src/tools/text/transcribe/page';
import { SheetStory } from './download-sheet';

const tool = {
  id: 'transcribe',
  name: 'Transcribe',
  description: 'Turn speech in audio or video into text.',
  needs: ['speech' as const],
};

export default function Story() {
  return (
    <SheetStory
      tool={tool}
      Page={Page}
      area="speech"
      id="whisper-base"
      installed={['whisper-cpp', 'whisper-small']}
    />
  );
}
