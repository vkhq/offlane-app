// Extract Pages with pages 8, 2, 3 and 12 marked in that order, saved in
// the order marked, with a copy of the other eight: each page taken shows
// its place among those saved.

import ExtractPages from '../../../src/tools/pdf/extract-pages/page';
import { ToolStory } from './compress-tool';
import { extractTool } from './extract-pages';

export default function ExtractPagesMarked() {
  return (
    <ToolStory
      tool={extractTool}
      Page={ExtractPages}
      tokens={['text-12']}
      state={{
        pages: '8, 2-3, 12',
        choice: { order: 'marked', into: 'one', rest: true },
      }}
    />
  );
}
