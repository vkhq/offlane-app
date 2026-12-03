// Compress PDF's screen. With one file: a page of it, big, at real size,
// as it is and as the chosen preset would make it, with a handle between
// the two to drag, and the page picker over it. With several: a list of
// them with their sizes now and likely after. Beside the work: the three
// presets, each with its likely size and saving; Target Size… to aim
// under a size instead; and what the file's bytes are spent on, which is
// why a PDF of text hardly gets smaller.
//
// Nothing here makes a file: the sizes and the page compared are main's
// estimates, worked out in a worker of their own. The main button runs the
// tool through the queue, a run for each file.

import { useId, useState } from 'react';

import {
  type PresetName,
  sizeWords,
  weightShares,
} from 'offlane-core/shared/pdf/compress';
import {
  type ReadyDoc,
  counted,
  readyDocs,
} from 'offlane-core/shared/pdf/desk';
import { widthFor } from 'offlane-core/shared/pdf/pageUrl';
import { HALF } from '../../../shared/pdf/beforeAfter';
import {
  BeforeAfter,
  ChevronLeft,
  ChevronRight,
  Desk,
  FilePdf,
  MainButton,
  PanelSection,
  Strip,
  X,
  type ToolPageProps,
  dropPdfs,
  styles,
  useDeskRun,
  useDocuments,
  useTabState,
  withSizes,
  withStep,
} from '../../ui';
import {
  DEFAULT_TITLE,
  PRESET_CHOICES,
  addSizes,
  nothingToSave,
  parseTarget,
  presetOf,
  savingLine,
  targetGuess,
  targetLine,
} from 'offlane-core/tools/pdf/compress-pdf/choices';
import { options } from 'offlane-core/tools/pdf/compress-pdf/options';
import { type Estimated, useComparison, useEstimates } from './useLooks';

/**
 * As a later step on a canvas, after a tool that made a PDF: the preset and
 * a size to aim under, plainly, and the button. A PDF made by an earlier
 * step is never locked (only Add Password locks one, on a Desk of its
 * own), so no password is asked for there.
 */
export default withStep(CompressPdf, {
  input: withSizes(dropPdfs()),
  options: { preset: options.preset, target: options.target },
  action: 'Compress',
});

function CompressPdf({ tool }: ToolPageProps) {
  const documents = useDocuments();
  const [title, setTitle] = useTabState('preset', DEFAULT_TITLE);
  const preset: PresetName = presetOf(title) ?? 'balanced';
  const [target, setTarget] = useTabState('target', '');
  const [aiming, setAiming] = useTabState('aiming', false);
  const aim = aiming ? parseTarget(target) : null;
  const aimBytes = aim?.ok ? aim.bytes : null;

  const desk = useDeskRun({
    tool,
    documents,
    action: 'Compress',
    summary:
      aiming && aimBytes !== null ? `Under ${sizeWords(aimBytes)}` : title,
  });
  const ready = readyDocs(documents.docs);
  const estimateOf = useEstimates(ready, desk.working);
  const estimates = ready.map(estimateOf);
  const known = estimates.flatMap((each) =>
    each.state === 'ready' ? [each.value] : [],
  );
  const allKnown = ready.length > 0 && known.length === ready.length;
  const one = documents.docs.length === 1 ? (ready[0] ?? null) : null;

  const label =
    ready.length > 1
      ? `Compress ${counted(ready.length, 'PDF')}`
      : 'Compress PDF';
  const reason = aim && !aim.ok ? aim.message : '';

  return (
    <Desk
      tool={tool}
      documents={documents}
      several
      holding={desk.working}
      work={
        one ? (
          <Comparison doc={one} preset={preset} />
        ) : (
          <FileList ready={ready} estimates={estimates} preset={preset} />
        )
      }
      panel={
        <>
          <Presets
            title={title}
            onTitle={setTitle}
            aiming={aiming}
            sizes={allKnown ? addSizes(known.map((each) => each.sizes)) : null}
            original={known.reduce((sum, each) => sum + each.bytes, 0)}
            failed={estimates.find((each) => each.state === 'failed')}
          />
          <TargetSize
            aiming={aiming}
            onAiming={setAiming}
            text={target}
            onText={setTarget}
            problem={aim && !aim.ok ? aim.message : ''}
            guess={
              aimBytes !== null && allKnown
                ? targetLine(
                    targetGuess(
                      addSizes(known.map((each) => each.sizes)),
                      aimBytes,
                    ),
                    aimBytes,
                  )
                : ''
            }
          />
          {allKnown && (
            <Weight
              title={ready.length > 1 ? 'In These Files' : 'In This File'}
              estimates={known.map((each) => each.weight)}
            />
          )}
        </>
      }
      main={
        <MainButton
          label={label}
          reason={reason}
          onPress={async () => {
            await desk.run({
              values: {
                preset: title,
                target: aiming ? target.trim() : '',
              },
              password: 'password',
              detail:
                aiming && aimBytes !== null
                  ? `under ${sizeWords(aimBytes)}`
                  : title,
            });
          }}
        />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}

/** One file's page compared, at real size, with the page picker over it. */
function Comparison({ doc, preset }: { doc: ReadyDoc; preset: PresetName }) {
  const { pages } = doc.info;
  const [chosen, setChosen] = useTabState('page', 0);
  const [at, setAt] = useState(HALF);
  const page = Math.min(Math.max(0, chosen), pages.length - 1);
  const { width, height } = pages[page];
  const pictureWidth = widthFor(width, window.devicePixelRatio);
  const compared = useComparison(
    doc.info.id,
    doc.info.version,
    page,
    preset,
    pictureWidth,
  );
  const fieldId = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const go = (to: number) => {
    setTyped(null);
    setChosen(Math.min(Math.max(0, to), pages.length - 1));
  };

  return (
    <div className="h-full overflow-auto">
      <div className="flex min-h-full min-w-fit flex-col items-center gap-3 px-6 py-4">
        <div className="flex items-center gap-1 text-[12px] text-ink-soft">
          <button
            type="button"
            aria-label="Previous Page"
            disabled={page === 0}
            onClick={() => go(page - 1)}
            className={`${styles.iconButton} disabled:cursor-default disabled:opacity-40`}
          >
            <ChevronLeft size={15} />
          </button>
          <label htmlFor={fieldId}>Page</label>
          <input
            id={fieldId}
            inputMode="numeric"
            value={typed ?? String(page + 1)}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                setTyped(null);
                event.currentTarget.blur();
              }
            }}
            onBlur={() => {
              const number = Number.parseInt(typed ?? '', 10);
              if (Number.isFinite(number)) go(number - 1);
              else setTyped(null);
            }}
            className="h-6 w-10 rounded-md bg-field text-center text-[12px] text-ink tabular-nums outline-none focus:ring-3 focus:ring-accent"
          />
          <span className="tabular-nums">of {pages.length}</span>
          <button
            type="button"
            aria-label="Next Page"
            disabled={page >= pages.length - 1}
            onClick={() => go(page + 1)}
            className={`${styles.iconButton} disabled:cursor-default disabled:opacity-40`}
          >
            <ChevronRight size={15} />
          </button>
        </div>
        <BeforeAfter
          before={compared.before}
          after={compared.after}
          size={[width, height]}
          at={at}
          onAt={setAt}
          drawing={compared.drawing}
          failed={compared.failed}
          onRetry={compared.retry}
          label={`Page ${page + 1} of ${pages.length}, before and after`}
        />
        <p className="text-[12px] text-ink-soft">
          At real size. Drag the handle to compare.
        </p>
      </div>
    </div>
  );
}

/** Several files: each with its size now and likely after. */
function FileList({
  ready,
  estimates,
  preset,
}: {
  ready: readonly ReadyDoc[];
  estimates: readonly Estimated[];
  preset: PresetName;
}) {
  return (
    <div className="h-full overflow-auto px-6 py-4">
      <ul
        aria-label="Files"
        className="mx-auto flex max-w-160 flex-col gap-1.5"
      >
        {ready.map((doc, at) => {
          const estimate = estimates[at];
          return (
            <li
              key={doc.key}
              className="flex h-12 items-center gap-3 rounded-lg bg-canvas px-3 shadow-float"
            >
              <FilePdf size={18} className="shrink-0 text-ink-faint" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                {doc.name}
              </span>
              <span className="shrink-0 text-[12px] text-ink-soft tabular-nums">
                {sizeWords(doc.info.bytes)}
                {' → '}
                {estimate.state === 'ready'
                  ? savingLine(
                      estimate.value.bytes,
                      estimate.value.sizes[preset],
                    )
                  : estimate.state === 'working'
                    ? 'Working out…'
                    : estimate.message}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The three presets, as one choice, each with its likely size. */
function Presets({
  title,
  onTitle,
  aiming,
  sizes,
  original,
  failed,
}: {
  title: string;
  onTitle: (title: string) => void;
  aiming: boolean;
  sizes: Record<PresetName, number> | null;
  original: number;
  failed?: Estimated;
}) {
  const name = useId();
  const smallAlready = sizes !== null && nothingToSave(original, sizes);
  return (
    <PanelSection title="Quality">
      <div
        role="radiogroup"
        aria-label="Quality"
        className="flex flex-col gap-1"
      >
        {PRESET_CHOICES.map((choice) => {
          const on = choice.title === title;
          return (
            <label
              key={choice.name}
              className={`flex cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 ${
                on && !aiming
                  ? 'bg-brand-soft ring-2 ring-brand'
                  : 'hover:bg-ink/5'
              } ${aiming ? 'opacity-50' : ''}`}
            >
              <input
                type="radio"
                name={name}
                checked={on}
                disabled={aiming}
                onChange={() => onTitle(choice.title)}
                className="mt-0.5 accent-brand"
              />
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px] font-medium">
                  {choice.title}
                  <span className="pl-1.5 text-[12px] font-normal text-ink-soft">
                    {choice.dpi} dpi
                  </span>
                </span>
                <span className="text-[12px] text-ink-soft tabular-nums">
                  {sizes
                    ? savingLine(original, sizes[choice.name])
                    : failed?.state === 'failed'
                      ? failed.message
                      : 'Working out its size…'}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {smallAlready && !aiming && (
        <p className="text-[12px] text-ink-soft">
          Most of this file is text and fonts, which are already packed.
        </p>
      )}
    </PanelSection>
  );
}

/** Aiming under a size instead of choosing a preset. */
function TargetSize({
  aiming,
  onAiming,
  text,
  onText,
  problem,
  guess,
}: {
  aiming: boolean;
  onAiming: (aiming: boolean) => void;
  text: string;
  onText: (text: string) => void;
  problem: string;
  guess: string;
}) {
  const fieldId = useId();
  const problemId = useId();
  if (!aiming) {
    return (
      <div className="px-2.5">
        <button
          type="button"
          onClick={() => onAiming(true)}
          className={styles.smallButton}
        >
          Target Size…
        </button>
      </div>
    );
  }
  return (
    <PanelSection title="Target Size">
      <div className="flex items-center gap-2">
        <label htmlFor={fieldId} className="text-[13px] text-ink-soft">
          Under
        </label>
        <input
          id={fieldId}
          // Shown when the person asks for it, to type into straight away.
          autoFocus
          value={text}
          placeholder="5 MB"
          maxLength={40}
          spellCheck={false}
          aria-invalid={problem !== ''}
          aria-describedby={problem ? problemId : undefined}
          onChange={(event) => onText(event.target.value)}
          className="h-7.5 min-w-0 flex-1 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent"
        />
        <button
          type="button"
          aria-label="Stop Aiming at a Size"
          onClick={() => onAiming(false)}
          className={styles.iconButton}
        >
          <X size={14} />
        </button>
      </div>
      <p id={problemId} className="text-[12px] text-ink-soft">
        {problem ||
          guess ||
          'Tries Best Quality first, then smaller, until it’s under this size.'}
      </p>
    </PanelSection>
  );
}

/** What the files' bytes are spent on, in one bar. */
function Weight({
  title,
  estimates,
}: {
  title: string;
  estimates: readonly { pictures: number; fonts: number; other: number }[];
}) {
  const sum = estimates.reduce(
    (all, each) => ({
      pictures: all.pictures + each.pictures,
      fonts: all.fonts + each.fonts,
      other: all.other + each.other,
    }),
    { pictures: 0, fonts: 0, other: 0 },
  );
  const shares = weightShares({ total: 0, ...sum });
  const parts = [
    { name: 'Pictures', share: shares.pictures, tone: 'bg-brand' },
    { name: 'Fonts', share: shares.fonts, tone: 'bg-ink-soft' },
    { name: 'Other', share: shares.other, tone: 'bg-ink-faint' },
  ];
  return (
    <PanelSection title={title}>
      <div
        aria-hidden
        className="flex h-2 overflow-hidden rounded-full bg-field"
      >
        {parts.map((part) => (
          <span
            key={part.name}
            // Each part's share is the file's own.
            style={{ width: `${part.share}%` }}
            className={part.tone}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-ink-soft">
        {parts.map((part) => (
          <li key={part.name} className="flex items-center gap-1.5">
            <span aria-hidden className={`size-2 rounded-full ${part.tone}`} />
            {part.name} {part.share}%
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}
