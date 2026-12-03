import { dropImages, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/images/remove-metadata/options';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Remove Metadata',
});
