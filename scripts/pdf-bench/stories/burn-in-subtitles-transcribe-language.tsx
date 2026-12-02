// Burn In Subtitles with Transcribe chosen in French, which this Mac lists
// but hasn't downloaded from Apple: the card in place of the button says
// so, with Download, as Transcribe's own page does.

import { BurnInStory, transcribing } from './burn-in-subtitles';

export default function BurnInSubtitlesTranscribeLanguage() {
  return <BurnInStory chosen={false} heard={transcribing('fr-FR')} />;
}
