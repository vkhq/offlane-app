import { cutoutProblem } from 'offlane-core/shared/images/cutout';
import { dropImages, standardTool } from '../../ui';
import { CutoutPreview } from './CutoutPreview';
import { options } from 'offlane-core/tools/images/remove-background/options';

export default standardTool({
  input: dropImages(),
  options,
  action: 'Remove Background',
  // The first picture cut out, before every picture is.
  preview: { label: 'Preview', view: CutoutPreview },
  // JPEG with nothing behind the subject: said, never changed for PNG.
  blocked: (values) => cutoutProblem(values),
});
