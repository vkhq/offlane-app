import { AudioTrimEditor, drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/audio/trim-audio/options';

export default standardTool({
  input: drop('audio', 'audio/*', 'MP3, M4A, WAV, FLAC, OGG, AIFF and WMA'),
  options,
  action: 'Trim',
  // Start and End set on a timeline of the sound's waveform, one file at
  // a time.
  editor: AudioTrimEditor,
});
