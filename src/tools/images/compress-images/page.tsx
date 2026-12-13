import { fitTarget } from 'offlane-core/tools/options';
import { dropImages, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/images/compress-images/options';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Compress',
  // A size typed for Other Size that can't be read holds the button, saying
  // why, rather than every picture failing once it runs.
  blocked: (values) => {
    const target = fitTarget(values.fit, values.size);
    return target.ok ? null : target.message;
  },
});
