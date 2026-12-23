// Sign PDF: a PDF's pages in the Viewer, and in the panel the signatures
// kept, to pick up and place on them, with a date, text typed in place, a
// tick and a cross. What is
// placed snaps to empty signature fields and to lines labelled to sign on,
// can be moved, resized, repeated on other pages and removed, and every
// change can be undone. A form's fields are filled in right on the pages.
// The main button counts the pages signed (or, with nothing placed, the
// fields filled in); the copy it saves has the pictures on its pages and
// the form filled in, and the PDF given is never changed.
//
// Kept apart from page.tsx, which gives it the app's Desk, so the bench can
// show it with its own.

import { type ComponentType, useMemo, useRef } from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { readyDocs } from 'offlane-core/shared/pdf/desk';
import { fillWork, filledList } from 'offlane-core/shared/pdf/fill';
import { numberUnder } from '../../../shared/pdf/grid';
import type { Carried, Thing } from 'offlane-core/shared/pdf/place';
import type { SignaturesApi } from 'offlane-core/shared/pdf/signatures';
import {
  type TextChoice,
  readChoice,
  textHeight,
  textWidth,
} from 'offlane-core/shared/pdf/typing';
import { shownSize } from 'offlane-core/shared/pdf/view';
import {
  Calendar,
  DateSettings,
  type DeskProps,
  type Documents,
  Fields,
  FormPanel,
  MainButton,
  PanelSection,
  SaveAs,
  SignPanel,
  type Signatures,
  Strip,
  TextSettings,
  Things,
  type Tool,
  Type,
  Viewer,
  ViewerBar,
  dateCarried,
  measureText,
  textCarried,
  useDeskRun,
  useDocuments,
  useMacLocale,
  useFormFilling,
  usePages,
  usePlacing,
  useSignatures,
  useTabState,
  useTextThings,
} from '../../pdfParts';
import { useTargets } from './useTargets';
import {
  CROSS,
  NOT_A_CERTIFICATE,
  TICK,
  carriedFor,
  doneWords,
  mainLabel,
  markOf,
  nameFor,
  runValues,
  saveReason,
  stemOf,
  workOf,
} from 'offlane-core/tools/pdf/sign-pdf/work';

/** Text picked up again in a new size or colour, as chosen while it is
 *  carried. */
function recarried(carried: Carried, choice: TextChoice): Carried {
  if (carried.kind !== 'text') return carried;
  const { text } = carried;
  const { colour: _was, ...rest } = carried;
  return {
    ...rest,
    size: choice.size,
    ...(choice.colour !== 'black' && { colour: choice.colour }),
    width: textWidth(measureText(text, choice.size), text, choice.size),
    height: textHeight(text, choice.size),
  };
}

/** Nothing placed or filled in, the same each time. */
const NOTHING = workOf([]);

/** What a save would make of things placed and fields filled in, as one
 *  short text: just the things' when nothing is filled in. */
const workWith = (things: string, fields: string) =>
  fields === '' ? things : `${things}\n${fields}`;

type ScreenTool = Pick<Tool, 'id' | 'name' | 'description'>;

export function SignPdf({
  tool,
  action,
  DeskView,
  signaturesApi,
}: {
  tool: ScreenTool;
  /** The verb of its runs: "Sign". */
  action: string;
  /** The Desk to work in: the app's, which knows every tool. */
  DeskView: ComponentType<DeskProps>;
  /** Where signatures are kept: window.signatures, or a stand-in. */
  signaturesApi?: SignaturesApi;
}) {
  const documents = useDocuments({ single: true });
  const signatures = useSignatures(signaturesApi);
  // Another file in this one's place starts afresh: what was placed was
  // placed on the one before.
  const key = documents.docs[0]?.key ?? '';
  return (
    <Signing
      key={key}
      fileKey={key}
      tool={tool}
      action={action}
      documents={documents}
      signatures={signatures}
      DeskView={DeskView}
      signaturesApi={signaturesApi}
    />
  );
}

function Signing({
  fileKey,
  tool,
  action,
  documents,
  signatures,
  DeskView,
  signaturesApi,
}: {
  fileKey: string;
  tool: ScreenTool;
  action: string;
  documents: Documents;
  signatures: Signatures;
  DeskView: ComponentType<DeskProps>;
  signaturesApi?: SignaturesApi;
}) {
  const doc = readyDocs(documents.docs)[0];
  const info = doc?.info ?? null;
  const which = info ? `${info.id}@${info.version}` : '';
  // What is placed is kept by the file it was placed on.
  const mark = doc
    ? markOf(doc.name, doc.info.bytes, doc.info.pages.length)
    : '';
  const pages = useMemo<BoardPage[]>(
    () =>
      info
        ? info.pages.map((page, i) => ({
            key: `${fileKey}-${i}`,
            doc: info.id,
            page: i,
            turn: 0,
            size: [page.width, page.height],
          }))
        : [],
    // Made again only when the file opens, or opens again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [which],
  );
  const labels = useMemo(
    () =>
      pages.map((page, place) =>
        numberUnder(info?.pages[page.page]?.label, page.page, place),
      ),
    // As the pages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pages],
  );

  // Kept with the tab: the view, what is placed (with the file it was
  // placed on), what was last saved of it, and the choices.
  const [view, setView] = useTabState<unknown>('view', null);
  const [placed, setPlaced] = useTabState<{
    mark: string;
    things: Thing[];
  } | null>('placed', null);
  const [base, setBase] = useTabState<{ mark: string; work: string } | null>(
    'placed-saved',
    null,
  );
  const [form, setForm] = useTabState<{
    mark: string;
    filled: unknown;
  } | null>('filled', null);
  const [name, setName] = useTabState('name', '');
  const [flatten, setFlatten] = useTabState('flatten', true);
  // What the next text or date is made with.
  const [keptChoice, setKeptChoice] = useTabState<unknown>('text', null);
  const choice = readChoice(keptChoice);
  const locale = useMacLocale();

  const viewer = usePages({
    pages,
    saved: view ?? undefined,
    onView: setView,
  });
  const placing = usePlacing({
    pages,
    saved: placed?.mark === mark ? placed.things : undefined,
    onChange: (things) => setPlaced({ mark, things }),
  });
  const { things } = placing;
  const texts = useTextThings({
    placing,
    letGo: () => viewer.element?.focus({ preventScroll: true }),
  });
  const sizes = useMemo(() => pages.map(shownSize), [pages]);
  const targets = useTargets({
    doc: info,
    first: viewer.drawn.first,
    last: viewer.drawn.last,
    sizes,
  });

  const filling = useFormFilling({
    doc: info,
    viewer,
    saved: form?.mark === mark ? form.filled : undefined,
    onChange: (filled) => setForm({ mark, filled }),
  });
  const fieldsWork = fillWork(filledList(filling.entries, filling.filled));

  const work = workWith(workOf(things), fieldsWork);
  const saved = base?.mark === mark ? base.work : NOTHING;
  const unsaved = work !== saved;
  const desk = useDeskRun({
    tool,
    documents,
    choices: [name, flatten],
    action,
    summary: doneWords(things, filling.count),
    unsaved,
    work,
    onSaved: (done) => setBase({ mark, work: done }),
  });

  // Until the list is read, every signature placed is taken to be there.
  const have = useMemo(
    () =>
      signatures.read
        ? new Set(signatures.items.map(({ id }) => id))
        : new Set(
            things.flatMap((thing) =>
              thing.kind === 'picture' ? [thing.picture] : [],
            ),
          ),
    [signatures.read, signatures.items, things],
  );
  // A PDF with a form can be saved with only its fields filled in.
  const formCount = filling.entries.length > 0 ? filling.count : null;
  const reason = info ? saveReason(things, have, undefined, formCount) : '';

  const latest = useRef({ things, name, flatten, have, fieldsWork, formCount });
  latest.current = { things, name, flatten, have, fieldsWork, formCount };
  const save = async () => {
    const now = latest.current;
    if (saveReason(now.things, now.have, undefined, now.formCount)) return;
    await desk.run({
      values: runValues(now.things, now.name, now.flatten, now.fieldsWork),
      password: 'password',
      detail: doneWords(now.things, now.formCount ?? 0),
    });
  };

  // What is offered under the signatures: a date and text in the size and
  // colour chosen, a tick and a cross.
  const marks = [
    {
      label: 'Date',
      carried: dateCarried(choice, locale),
      holds: (carried: Carried) =>
        carried.kind === 'text' && carried.date !== undefined,
      icon: Calendar,
    },
    {
      label: 'Text',
      carried: textCarried(choice),
      holds: (carried: Carried) =>
        carried.kind === 'text' && carried.date === undefined,
      icon: Type,
    },
    { label: 'Tick', carried: TICK },
    { label: 'Cross', carried: CROSS },
  ];

  // The text chosen on the pages, whose size and colour the panel shows;
  // else the text being carried, which a choice there picks up again.
  const chosen = things.find(({ id }) => id === placing.selected);
  const chosenText = chosen?.kind === 'text' ? chosen : null;
  const carryingText =
    placing.carrying?.kind === 'text' ? placing.carrying : null;
  const choose = (next: TextChoice) => {
    setKeptChoice(next);
    if (!chosenText && carryingText)
      placing.carry(recarried(carryingText, next));
  };

  // A signature deleted from the panel takes what was placed of it along;
  // Undo brings that back, and saving then says it is gone.
  const deleted = (id: string) => {
    const ids = placing.things.flatMap((thing) =>
      thing.kind === 'picture' && thing.picture === id ? [thing.id] : [],
    );
    if (ids.length > 0) placing.run({ do: 'remove', ids });
  };

  return (
    <div className="flex h-full min-w-0 flex-1">
      <DeskView
        tool={tool}
        documents={documents}
        zoom={info ? <ViewerBar viewer={viewer} labels={labels} /> : undefined}
        history={
          info
            ? {
                undo:
                  placing.history.past.length > 0 ? placing.undoTitle : null,
                redo:
                  placing.history.future.length > 0 ? placing.redoTitle : null,
                onUndo: placing.undo,
                onRedo: placing.redo,
              }
            : undefined
        }
        holding={unsaved || desk.working}
        work={
          info && (
            <Viewer
              viewer={viewer}
              pages={pages}
              docs={documents.infos}
              label={`Pages of ${stemOf(doc?.name ?? 'PDF')}`}
              layer={
                <>
                  <Fields viewer={viewer} filling={filling} />
                  <Things
                    viewer={viewer}
                    placing={placing}
                    pages={pages}
                    docs={documents.infos}
                    targets={targets}
                    pictures={signatures.pictures}
                    face={texts.face}
                    onOpen={(thing) => texts.edit(thing.id)}
                  />
                </>
              }
            />
          )
        }
        panel={
          info && (
            <>
              <SignPanel
                signatures={signatures}
                placing={placing}
                page={viewer.page}
                carriedFor={carriedFor}
                marks={marks}
                onDeleted={deleted}
                {...(signaturesApi && { api: signaturesApi })}
              />
              {(chosenText || carryingText) && (
                <TextSettings
                  thing={chosenText}
                  choice={choice}
                  onChoice={choose}
                  onWrite={(change) => {
                    if (chosenText) texts.write(chosenText.id, change);
                  }}
                >
                  {chosenText?.date && (
                    <DateSettings
                      thing={{ ...chosenText, date: chosenText.date }}
                      locale={locale}
                      onWrite={(change) => texts.write(chosenText.id, change)}
                    />
                  )}
                </TextSettings>
              )}
              <FormPanel filling={filling} />
              <SaveAs
                value={name}
                onChange={setName}
                placeholder={nameFor(doc?.name)}
              />
              <PanelSection title="Save">
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="accent-brand"
                    checked={flatten}
                    onChange={(event) => setFlatten(event.target.checked)}
                  />
                  Make Permanent
                </label>
                <p className="text-[12px] leading-snug text-ink-soft">
                  {flatten
                    ? 'Form fields and notes become part of the page.'
                    : 'Form fields can still be filled in.'}{' '}
                  {NOT_A_CERTIFICATE}
                </p>
              </PanelSection>
            </>
          )
        }
        main={
          <MainButton
            label={mainLabel(things, filling.count)}
            reason={reason}
            onPress={save}
          />
        }
        strip={<Strip run={desk} toolId={tool.id} />}
      />
    </div>
  );
}
