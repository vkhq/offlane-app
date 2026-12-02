// Burn In Subtitles on macOS's engine, its Style menu open: Box, which only
// FFmpeg draws, is greyed with the words why.

import { BurnInStory } from './burn-in-subtitles';
import { useOpenMenu } from './media-engine-unreadable';

export default function MediaEngineStyle() {
  useOpenMenu('Style');
  return <BurnInStory chosen />;
}
