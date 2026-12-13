import { fitTarget } from 'offlane-core/tools/options';
import { dropVideos, standardTool, withSizes } from '../../ui';
import { options } from 'offlane-core/tools/video/compress-video/options';

export default standardTool({
  input: withSizes(dropVideos()),
  options,
  action: 'Compress',
  // A size typed for Other Size that can't be read holds the button, saying
  // why, rather than every file failing once it runs.
  blocked: (values) => {
    const target = fitTarget(values.fit, values.size);
    return target.ok ? null : target.message;
  },
});
