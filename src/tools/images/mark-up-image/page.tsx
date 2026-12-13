import { dropImages, standardTool } from '../../ui';
import { MarkUpEditor } from './MarkUpEditor';
import { options } from 'offlane-core/tools/images/mark-up-image/options';
import { heldBy } from '../../../shared/markup/work';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Save',
  // The picture, to draw on, blur, cover and crop; it keeps what is done
  // in the `marks` value, which the save sends.
  editor: MarkUpEditor,
  // Nothing marked yet, or work the core wouldn't take: said, not run.
  blocked: (values) => heldBy(values.marks),
});
