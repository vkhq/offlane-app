import { dropVideos, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/video/convert-video/options';

export default standardTool({
  input: dropVideos(),
  options,
  action: 'Convert',
});
