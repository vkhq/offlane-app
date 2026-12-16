import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/text/extract-text/options';
import { withRawFiles } from '../../../shared/pictureFiles';
import { runningNote } from './running';

export default standardTool({
  // Pictures, camera RAW files among them, and PDFs.
  input: drop(
    'image',
    withRawFiles('image/*,application/pdf'),
    'JPEG, PNG, HEIC, TIFF, camera RAW and PDF',
  ),
  options,
  action: 'Extract Text',
  runningNote,
});
