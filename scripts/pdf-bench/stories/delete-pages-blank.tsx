// Delete Pages on a PDF of five pages, three of them blank: once they have
// been looked at, the panel offers to mark them.

import DeletePages from '../../../src/tools/pdf/delete-pages/page';
import { ToolStory } from './compress-tool';
import { deleteTool } from './delete-pages';

export default function DeletePagesBlank() {
  return (
    <ToolStory tool={deleteTool} Page={DeletePages} tokens={['blank-pages']} />
  );
}
