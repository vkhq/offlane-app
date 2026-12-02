// Remove PDF Metadata's screen: Plan.pdf on the Desk, with metadata in
// every place a PDF keeps it, and the card listing what it holds, each
// ticked; the name to save as and the main button in the panel. The other
// remove-pdf-metadata-* stories show some unticked, several files, and a
// PDF with none, through `RemovePdfMetadataStory`.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { MainButton, SaveAs } from '../../../src/renderer/pdf/desk/Panel';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import { readyDocs } from '../../../src/shared/pdf/desk';
import {
  ALL_CHOSEN,
  CLEAN_SUFFIX,
  type MetadataChoice,
  type MetadataFound,
  metadataRows,
  removeView,
} from '../../../src/shared/pdf/metadata';
import { useFound } from '../../../src/tools/pdf/remove-pdf-metadata/useFound';
import {
  type Waiting,
  WhatsThere,
} from '../../../src/tools/pdf/remove-pdf-metadata/WhatsThere';

const tool = {
  id: 'remove-pdf-metadata',
  name: 'Remove PDF Metadata',
  description:
    'Take the author, dates, comments and hidden details out of a PDF.',
};

/** The bench's samples by token, with the names the bench gives them. */
const names: Record<string, string> = {
  'with-metadata': 'Plan.pdf',
  'text-3': 'Three Pages.pdf',
  attachments: 'Attachments.pdf',
};

const sample = (token: string): DeskItem => ({
  kind: 'saved-file',
  token,
  name: names[token] ?? `${token}.pdf`,
  size: 0,
  type: 'application/pdf',
});

export function RemovePdfMetadataStory({
  tokens = ['with-metadata'],
  choice = ALL_CHOSEN,
}: {
  tokens?: readonly string[];
  choice?: MetadataChoice;
}) {
  useState(() => {
    seedTab('', `/${tool.id}`, { items: tokens.map(sample) });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host chosen={choice} />
    </MemoryRouter>
  );
}

function Host({ chosen }: { chosen: MetadataChoice }) {
  const documents = useDocuments();
  const [choice, setChoice] = useState(chosen);
  const [name, setName] = useState('');
  const ready = readyDocs(documents.docs);
  const found = useFound(ready);
  const states = ready.map(found.of);
  const values = states.map((state) =>
    state.state === 'ready' ? state.value : null,
  );
  const known = values.filter((one): one is MetadataFound => one !== null);
  const view = removeView(values, choice);
  const waiting: Waiting[] = ready.flatMap((doc, at) => {
    const state = states[at];
    if (state.state === 'ready') return [];
    return [
      {
        key: doc.key,
        name: doc.name,
        failed: state.state === 'failed' ? state.message : '',
        onRetry: () => found.retry(doc),
      },
    ];
  });
  const single = ready.length === 1 ? ready[0] : null;
  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        several
        work={
          ready.length > 0 && (
            <WhatsThere
              rows={metadataRows(known, choice)}
              waiting={waiting}
              several={ready.length > 1}
              onTick={(kind, ticked) =>
                setChoice((now) => ({ ...now, [kind]: ticked }))
              }
            />
          )
        }
        panel={
          view.files.length <= 1 ? (
            <SaveAs
              value={name}
              onChange={setName}
              placeholder={`${single ? single.name.replace(/\.pdf$/i, '') : 'PDF'}${CLEAN_SUFFIX}`}
            />
          ) : undefined
        }
        main={
          <MainButton
            label={view.button}
            reason={view.reason}
            onPress={() => {}}
          />
        }
      />
    </div>
  );
}

export default function RemovePdfMetadata() {
  return <RemovePdfMetadataStory />;
}
