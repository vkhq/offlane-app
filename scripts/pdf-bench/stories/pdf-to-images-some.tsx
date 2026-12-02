// PDF to Images with a few pages chosen by a typed range, as JPEG at
// 300 dpi.

import PdfToImages from '../../../src/tools/pdf/pdf-to-images/page';
import { ToolStory } from './compress-tool';
import { picturesTool } from './pdf-to-images';

export default function PdfToImagesSome() {
  return (
    <ToolStory
      tool={picturesTool}
      Page={PdfToImages}
      tokens={['mixed-sizes']}
      state={{ pages: '1-2, 4', format: 'JPEG', resolution: '300 dpi' }}
    />
  );
}
