import { drop, standardTool } from '../../ui';
import { options } from './options';

export default standardTool({
  // Pictures only for now, and files only: PDFs come later, and a link
  // would have to be downloaded first.
  input: drop('image', 'image/*', 'JPEG, PNG, HEIC and TIFF', false),
  options,
  action: 'Extract Text',
});
