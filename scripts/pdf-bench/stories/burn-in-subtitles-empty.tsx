// Burn In Subtitles with a video but no subtitle file yet: the preview
// says to choose one, and the button waits for it.

import { BurnInStory } from './burn-in-subtitles';

export default function BurnInSubtitlesEmpty() {
  return <BurnInStory chosen={false} />;
}
