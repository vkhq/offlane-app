import { type ReadyDoc, readyDocs } from 'offlane-core/shared/pdf/desk';
import {
  ALL_CHOSEN,
  CLEAN_SUFFIX,
  type ChosenKind,
  type MetadataChoice,
  type MetadataFound,
  checkChoice,
  choiceSummary,
  metadataRows,
  notReadReason,
  removeView,
} from 'offlane-core/shared/pdf/metadata';
import {
  Desk,
  MainButton,
  SaveAs,
  Strip,
  type ToolPageProps,
  useDeskRun,
  useDocuments,
  useMacLocale,
  useTabState,
} from '../../ui';
import { useFound } from './useFound';
import { type Waiting, WhatsThere } from './WhatsThere';

/** A PDF's name without ".pdf", for the name it is saved as. */
const stemOf = (name: string) => name.replace(/\.pdf$/i, '');

/**
 * Remove PDF Metadata's screen: the PDFs on the Desk, and a card in the
 * middle that says what they hold beside their pages (author, title,
 * software, dates, other details, attachments, comments and earlier
 * versions), each with a tick. The main button saves a copy of each file
 * that holds something ticked, without it; each copy is opened again and
 * checked before it is kept.
 */
export default function RemovePdfMetadataPage({ tool }: ToolPageProps) {
  const documents = useDocuments();
  const [saved, setChoice] = useTabState<MetadataChoice>('choice', ALL_CHOSEN);
  // What History gives back is checked as anything else would be.
  const choice = checkChoice(saved) ?? ALL_CHOSEN;
  const [name, setName] = useTabState('name', '');
  const desk = useDeskRun({
    tool,
    documents,
    choices: [saved, name],
    action: 'Remove Metadata',
    summary: choiceSummary(choice),
  });
  const locale = useMacLocale();

  const ready = readyDocs(documents.docs);
  const found = useFound(ready);
  const states = ready.map(found.of);
  const values = states.map((state) =>
    state.state === 'ready' ? state.value : null,
  );
  const known = values.filter((one): one is MetadataFound => one !== null);
  const dateWords = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  const rows = metadataRows(known, choice, dateWords);
  const view = removeView(values, choice);
  const waiting: Waiting[] = ready.flatMap((doc: ReadyDoc, at) => {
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

  // A file that couldn't be read holds the button until it is read again
  // or removed: what it holds isn't known.
  const unread = waiting.find((one) => one.failed);
  const reason = unread ? notReadReason(unread.name) : view.reason;

  const tick = (kind: ChosenKind, ticked: boolean) =>
    setChoice({ ...choice, [kind]: ticked });

  const run = view.files.map((at) => ready[at]);
  const single =
    run.length === 1 ? run[0] : ready.length === 1 ? ready[0] : null;

  const save = async () => {
    if (reason || run.length === 0) return;
    await desk.run({
      keys: run.map((doc) => doc.key),
      values: { ...choice, name },
      password: 'password',
      detail: choiceSummary(choice),
    });
  };

  return (
    <Desk
      tool={tool}
      documents={documents}
      several
      holding={desk.working}
      work={
        ready.length > 0 && (
          <WhatsThere
            rows={rows}
            waiting={waiting}
            several={ready.length > 1}
            onTick={tick}
          />
        )
      }
      panel={
        run.length <= 1 ? (
          <SaveAs
            value={name}
            onChange={setName}
            placeholder={`${single ? stemOf(single.name) : 'PDF'}${CLEAN_SUFFIX}`}
          />
        ) : undefined
      }
      main={<MainButton label={view.button} reason={reason} onPress={save} />}
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}
