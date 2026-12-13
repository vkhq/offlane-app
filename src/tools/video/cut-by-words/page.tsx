import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/video/cut-by-words/options';

export default standardTool({
  input: drop(
    'video',
    'video/*,audio/*',
    'MP4, MOV, MP3, M4A, WAV and other video and sound files',
  ),
  options,
  action: 'Cut by Words',
});
