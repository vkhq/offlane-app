// Burn In Subtitles with Transcribe chosen, in a language this Mac has:
// Language in the bar, and a sample line in the preview, as nothing is
// heard before the run.

import { BurnInStory, transcribing } from './burn-in-subtitles';

export default function BurnInSubtitlesTranscribe() {
  return <BurnInStory chosen={false} heard={transcribing('en-US')} />;
}
