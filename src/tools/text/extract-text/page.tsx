import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/text/extract-text/options';

export default standardTool({
  // Pictures and PDFs, and files only: a link would have to be downloaded
  // first.
  input: drop(
    'image',
    'image/*,application/pdf',
    'JPEG, PNG, HEIC, TIFF and PDF',
    false,
  ),
  options,
  action: 'Extract Text',
});
