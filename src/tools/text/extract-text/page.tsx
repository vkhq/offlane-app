import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/text/extract-text/options';

export default standardTool({
  // Pictures and PDFs.
  input: drop(
    'image',
    'image/*,application/pdf',
    'JPEG, PNG, HEIC, TIFF and PDF',
  ),
  options,
  action: 'Extract Text',
});
