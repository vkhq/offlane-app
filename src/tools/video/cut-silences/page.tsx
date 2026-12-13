import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/video/cut-silences/options';
import { useFillersReason } from './fillers';
import { SilencesEditor } from './SilencesEditor';

export default standardTool({
  // A talk or a podcast is cut alike: videos and sound files.
  input: drop(
    'video',
    'video/*,audio/*',
    'MP4, MOV, MP3, M4A, WAV and other video and sound files',
  ),
  options,
  action: 'Cut Silences',
  // The player and the sound's waveform, with what would be cut marked on
  // it, one file at a time.
  editor: SilencesEditor,
  // "Um" and "uh" are heard by Whisper only: until one is downloaded, the
  // way to get it is shown in place of the button.
  useReason: (values) => useFillersReason(values.fillers === true),
});
