import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/audio/convert-audio/options';

export default standardTool({
  input: drop('audio', 'audio/*', 'MP3, M4A, WAV, FLAC, OGG, AIFF and WMA'),
  options,
  action: 'Convert',
});
