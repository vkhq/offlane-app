import { dropImages, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/images/rotate-images/options';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Rotate',
});
