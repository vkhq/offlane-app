// Replace Audio on three videos with Loop to Fill: a line for each, as the
// song repeats under the longer ones and is cut on the shorter.

import { ReplaceAudioStory } from './replace-audio';

export default function ReplaceAudioSeveral() {
  return (
    <ReplaceAudioStory
      videos={[
        ['Beach Day.mp4', 185],
        ['Sunset.mov', 42],
        ['Harbour Walk.mp4', 3725],
      ]}
      song={['Summer Song.mp3', 130]}
      loop
    />
  );
}
