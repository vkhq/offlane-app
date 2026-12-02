// Delete Pages with the first three pages and the last marked, typed as a
// range: struck through and dimmed where they are, nine staying.

import DeletePages from '../../../src/tools/pdf/delete-pages/page';
import { ToolStory } from './compress-tool';
import { deleteTool } from './delete-pages';

export default function DeletePagesMarked() {
  return (
    <ToolStory
      tool={deleteTool}
      Page={DeletePages}
      tokens={['text-12']}
      state={{ pages: '1-3, last' }}
    />
  );
}
