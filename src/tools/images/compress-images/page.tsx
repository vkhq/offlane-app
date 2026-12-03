import { dropImages, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/images/compress-images/options';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Compress',
});
