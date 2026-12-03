import { SpeedEditor, dropVideos, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/video/change-speed/options';

export default standardTool({
  input: dropVideos(),
  options,
  action: 'Change Speed',
  // The video playing at the speed set on a slider; one video at a time.
  editor: SpeedEditor,
});
