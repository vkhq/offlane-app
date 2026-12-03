import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/audio/convert-audio/options';

export default standardTool({
  // Files only: a link would need downloading first (Download Video).
  input: drop(
    'audio',
    'audio/*',
    'MP3, M4A, WAV, FLAC, OGG, AIFF and WMA',
    false,
  ),
  options,
  action: 'Convert',
});
