// Extract Pages on a PDF labelled as a book is, saving two pages each in a
// PDF of its own, named by the label under the page.

import ExtractPages from '../../../src/tools/pdf/extract-pages/page';
import { ToolStory } from './compress-tool';
import { extractTool } from './extract-pages';

export default function ExtractPagesSeparate() {
  return (
    <ToolStory
      tool={extractTool}
      Page={ExtractPages}
      tokens={['labelled']}
      state={{
        pages: 'ii, 2',
        choice: { order: 'page', into: 'separate', rest: false },
      }}
    />
  );
}
