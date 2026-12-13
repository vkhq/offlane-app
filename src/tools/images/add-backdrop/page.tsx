import { dropImages, standardTool } from '../../ui';
import { BackdropPreview } from './BackdropPreview';
import { options } from 'offlane-core/tools/images/add-backdrop/options';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Add Backdrop',
  // The first picture on the backdrop chosen, drawn as the core lays it
  // out, and redrawn at once as each option changes.
  preview: { label: 'Preview', view: BackdropPreview },
});
