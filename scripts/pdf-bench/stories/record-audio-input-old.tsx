// Record Audio's Input menu open on a Mac too old to record its own sound:
// System Audio and Both are dimmed, saying why.

import { systemAudioReason } from 'offlane-core/shared/media/recordInputs';
import { InputStory } from './record-audio-input';

export default function RecordAudioInputOld() {
  return <InputStory reason={systemAudioReason('12.7.6')} />;
}
