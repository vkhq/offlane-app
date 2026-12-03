// A text tool's result card, as it sits in a tool's results: a plain
// text long enough to be cut, with its fade and Show All, and the line
// saying where it was made. text-result-markdown, text-result-transcript
// and text-result-translation show the other kinds.

import type { ReactNode } from 'react';

import { TextResult } from '../../../src/renderer/toolkit/TextResult';
import type { OutputText } from 'offlane-core/shared/textResult';

/** The column of a tool's page, on its canvas, around a result. */
export function Column({ children }: { children: ReactNode }) {
  return (
    <main className="h-full overflow-auto bg-group">
      <div className="mx-auto flex w-132 flex-col gap-3 py-8">{children}</div>
    </main>
  );
}

const paragraph =
  'The harbour was quiet that morning. Fishing boats rocked gently against the pier, their ropes creaking, while gulls circled over the market stalls. Élodie walked past the café on the corner, where the owner was already setting out chairs and chalking the day’s specials on a board: soupe de poisson, crêpes, and a tarte aux pommes still warm from the oven.';

export const longText: OutputText = {
  kind: 'plain',
  text: Array.from(
    { length: 14 },
    (_, index) => `${index + 1}. ${paragraph}`,
  ).join('\n\n'),
};

/** Nothing happens on the bench: the buttons are there to be seen. */
export const none = () => {};

export default function Story() {
  return (
    <Column>
      <TextResult
        title="Harbour Notes.txt"
        details="TXT · 5.1 KB"
        text={longText}
        made="Recognized on this Mac"
        onOpen={none}
        onReveal={none}
        onMenu={none}
      />
    </Column>
  );
}
