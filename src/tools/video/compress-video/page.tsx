import { dropVideos, standardTool, withSizes } from '../../ui';
import { options } from 'offlane-core/tools/video/compress-video/options';

export default standardTool({
  input: withSizes(dropVideos()),
  options,
  action: 'Compress',
});
