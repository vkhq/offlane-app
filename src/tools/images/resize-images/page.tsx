import { dropImages, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/images/resize-images/options';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Resize',
});
