// A summary's result card: Markdown, shown as the file holds it, short
// enough to be shown whole, with the line asking for it to be checked.
// See text-result for a plain text.

import { TextResult } from '../../../src/renderer/toolkit/TextResult';
import { madeOnThisMac } from '../../../src/shared/textResult';
import { Column, none } from './text-result';

const summary = [
  '# Harbour Notes',
  '',
  'A morning at the harbour, told through the people who work there.',
  '',
  '- The fishing boats come in before dawn; the catch is sold by eight.',
  '- Élodie runs the café on the corner and knows every regular by name.',
  '- The market moves indoors in winter, to the old customs house.',
  '',
  'See [the town’s guide](https://example.com/guide) for opening times.',
].join('\n');

export default function Story() {
  return (
    <Column>
      <TextResult
        title="Harbour Notes-summary.md"
        details="MD · 412 bytes"
        text={{ kind: 'markdown', text: summary }}
        made={madeOnThisMac('summarize')}
        onOpen={none}
        onReveal={none}
        onMenu={none}
      />
    </Column>
  );
}
