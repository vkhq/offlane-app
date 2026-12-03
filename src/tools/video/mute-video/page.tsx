import { dropVideos, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/video/mute-video/options';

export default standardTool({
  input: dropVideos(),
  options,
  action: 'Mute Video',
});
