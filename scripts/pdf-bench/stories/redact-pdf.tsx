// Redact PDF on its Desk: Plans.pdf, whose first page says "Meet in
// Zanzibar at noon.", with two places marked. One mark covers only the
// start of "Zanzibar", so the rest of the word is tinted, as it goes
// whole; the other is a box drawn over "noon." and the space after it.
// redact-pdf-preview shows the same marks as the new file will be, black;
// redact-pdf-none is Lease.pdf with nothing marked yet, all through
// `RedactStory`.

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import type { Tool } from '../../../src/renderer/toolkit/types';
import type { Thing } from 'offlane-core/shared/pdf/place';
import { RedactPdf } from '../../../src/tools/pdf/redact-pdf/Screen';
import { markOf } from '../../../src/tools/pdf/redact-pdf/work';
import { ToolStory } from './compress-tool';

export const redactTool = {
  id: 'redact-pdf',
  name: 'Redact PDF',
  description:
    'Black out words and pictures in a PDF, and take them out for good.',
};

/** The screen with the bench's Desk, as page.tsx gives it the app's. */
function RedactPage({ tool }: { tool: Tool }) {
  return <RedactPdf tool={tool} DeskView={Desk} action="Redact" />;
}

/** Two marks on Plans.pdf's first page, as the bench makes it. */
const things: Thing[] = [
  { id: 'start', kind: 'box', name: 'Mark', page: 0, box: [160, 76, 40, 20] },
  { id: 'noon', kind: 'box', name: 'Mark', page: 0, box: [282, 68, 68, 37] },
];

export function RedactStory({
  token = 'secret',
  state = {},
}: {
  token?: string;
  state?: Record<string, unknown>;
}) {
  return (
    <ToolStory
      tool={redactTool}
      Page={RedactPage}
      tokens={[token]}
      state={state}
    />
  );
}

/** The tab's state with the two marks, kept by the file they were made on:
 *  Plans.pdf's name, size and two pages. */
export const marked = {
  marks: { mark: markOf('Plans.pdf', 2_334, 2), things },
};

export default function RedactPdfStory() {
  return <RedactStory state={marked} />;
}
