// Crop Pages on its Desk: Lease.pdf's twelve pages laid on each other,
// with a box drawn in from every edge, so the part cut off is dimmed and
// the panel gives its margins. crop-pdf-mixed lays pages of different
// sizes on each other with nothing cut yet; crop-pdf-chosen crops pages
// typed as a range, through `CropStory`.

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import type { Tool } from '../../../src/renderer/toolkit/types';
import { CropPdf } from '../../../src/tools/pdf/crop-pdf/Screen';
import { markOf } from '../../../src/tools/pdf/crop-pdf/work';
import { ToolStory } from './compress-tool';

export const cropTool = {
  id: 'crop-pdf',
  name: 'Crop Pages',
  description: 'Trim the margins from the pages of a PDF.',
};

/** The screen with the bench's Desk, as page.tsx gives it the app's. */
function CropPage({ tool }: { tool: Tool }) {
  return <CropPdf tool={tool} DeskView={Desk} action="Crop" />;
}

export function CropStory({
  token = 'text-12',
  state = {},
}: {
  token?: string;
  state?: Record<string, unknown>;
}) {
  return (
    <ToolStory
      tool={cropTool}
      Page={CropPage}
      tokens={[token]}
      state={state}
    />
  );
}

export default function CropPdfStory() {
  return (
    <CropStory
      state={{
        // Lease.pdf as the bench makes it: its size, and twelve pages.
        box: { mark: markOf('Lease.pdf', 3_356, 12), box: [54, 60, 430, 640] },
      }}
    />
  );
}
