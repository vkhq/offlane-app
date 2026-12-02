// Delete Pages on its Desk: Lease.pdf's twelve pages, none marked yet.
// delete-pages-marked marks some by a typed range; delete-pages-blank
// opens a PDF with blank pages, which are offered to be marked.

import DeletePages from '../../../src/tools/pdf/delete-pages/page';
import { ToolStory } from './compress-tool';

export const deleteTool = {
  id: 'delete-pages',
  name: 'Delete Pages',
  description: "Remove the pages you don't need from a PDF.",
};

export default function DeletePagesStory() {
  return (
    <ToolStory tool={deleteTool} Page={DeletePages} tokens={['text-12']} />
  );
}
