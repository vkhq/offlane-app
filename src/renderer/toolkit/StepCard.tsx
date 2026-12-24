import { type ReactNode, useEffect, useRef, useState } from 'react';

import {
  type Options,
  type SettingValue,
  type ToolJob,
  parseValues,
  withoutSecrets,
} from 'offlane-core/shared/tools';
import type { FilePreview, MediaRef } from 'offlane-core/shared/types';
import { X } from '../components/icons';
import { useDownloads } from '../downloads';
import { addActivity } from '../history';
import { configOf, tools } from '../tools';
import { useCanvas } from './Canvas';
import { Arrow, FlowNode } from './Flow';
import { engineFiles } from './engines';
import { noteToolJobs, useAllJobs } from './jobs';
import { missingToolkits } from 'offlane-core/shared/toolkits';
import { useToolkits } from '../toolkits';
import { ToolkitNeeded } from './ToolkitNeeded';
import { filesNeeding, neededToolkits, notReadyNote } from './readiness';
import { useReadyIds } from './ready';
import { StepSound } from './AudioFileDetails';
import { type MediaItem, MediaStrip } from './MediaStrip';
import { RunSection, runsLock } from './RunSection';
import { useSavesTo } from './SavesTo';
import { keptAsRunStarts } from './rounds';
import { type Rerun, ownPatch, rerunOf, withPatch } from './rerun';
import type { ResultHelp } from './ResultCard';
import type { OptionHints, StandardTool } from './standardTool';
import { StageContext, type Step, type StepInput, useSteps } from './steps';
import { useOpenInTab } from './NextSteps';
import { type StepHold, autorunNow } from './stepHold';
import { iconButton, smallButton } from './styles';
import { SECRET_KEY, useTabRequest, useTabState } from '../tabState';
import { withTickets } from './useToolForm';
import { countedFiles, keptInputs } from './verbs';

/** The gap between branches side by side, and half of it, in px. */
const branchGap = 'gap-16';
const halfGap = '-left-8';
const halfGapRight = '-right-8';

/**
 * The steps that branch from a stage (`parent`, or null for the page's
 * own), side by side under it in the order they were added, each with its
 * own branches under it. One hangs straight below; several fork from a
 * line across, rounded at its ends, an arrow down from it to each.
 */
export function Branches({ parent }: { parent: string | null }) {
  const steps = useSteps();
  const branches = steps?.steps.filter((step) => step.parent === parent) ?? [];
  if (branches.length === 0) return null;
  const fork = branches.length > 1;
  return (
    <div className="flex flex-col items-center">
      {fork && (
        <span className="flow-line h-6 animate-grow-down motion-reduce:animate-none" />
      )}
      <div className={`flex items-start ${branchGap}`}>
        {branches.map((step, index) => {
          const first = index === 0;
          const last = index === branches.length - 1;
          return (
            <div key={step.id} className="relative flex flex-col items-center">
              {fork && (
                <span
                  aria-hidden
                  className={`absolute top-0 h-4 border-t-2 border-link ${
                    first
                      ? `left-[calc(50%-1px)] rounded-tl-[14px] border-l-2 ${halfGapRight}`
                      : last
                        ? `right-[calc(50%-1px)] rounded-tr-[14px] border-r-2 ${halfGap}`
                        : `${halfGap} ${halfGapRight}`
                  }`}
                />
              )}
              {/* From a rounded end, the arrow starts where its curve
                  ends, so it doesn't show through the curve. */}
              {fork && (first || last) ? (
                <div className="pt-4">
                  <Arrow length="h-6" />
                </div>
              ) : (
                <Arrow length="h-10" />
              )}
              <StepCard step={step} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * One step: a tool run on an earlier stage's outputs, branching below it.
 * Its input is fixed, as it comes from that stage (with checkboxes, among
 * several, for which to run on); its options, button and results are its
 * own, and the steps that branch from it hang below.
 */
function StepCard({ step }: { step: Step }) {
  const steps = useSteps();
  const tool = tools.find((candidate) => candidate.id === step.toolId);
  // A step saved with a tool that has no back end yet holds its button.
  const readyIds = useReadyIds();
  const notReady = readyIds !== null && !readyIds.has(step.toolId);
  const toolkitList = useToolkits();
  const allJobs = useAllJobs();
  const strip = useStripItems(step.inputs);
  const [config, setConfig] = useState<StandardTool<Options> | null>();
  // Kept with the tab, so a run asked for as it is left is still under way,
  // or says why it couldn't start, as it comes back.
  const [notice, setNotice] = useTabState(`view:step-notice:${step.id}`, '');
  const [busy, ask] = useTabRequest(`step:${step.id}`);
  const [hints, setHints] = useState<OptionHints>({});
  // What its tool knows of its inputs themselves, once its form is there
  // (see StepHolder): null until it has said.
  const [hold, setHold] = useState<StepHold | null>(null);
  const card = useRef<HTMLElement>(null);
  const canvas = useCanvas();
  const openInTab = useOpenInTab();
  // What is typed in its password options, kept with the tab but never
  // saved with the step, so History never holds a password.
  const [secrets, setSecrets] = useTabState<Record<string, SettingValue>>(
    `${SECRET_KEY}step:${step.id}`,
    {},
  );

  useEffect(() => {
    if (!tool) return;
    let live = true;
    void configOf(tool).then((loaded) => live && setConfig(loaded));
    return () => {
      live = false;
    };
  }, [tool]);

  // A step just added is glided to once its form is there.
  const fresh = steps?.added === step.id;
  useEffect(() => {
    if (!fresh || !config) return;
    const frame = requestAnimationFrame(() => {
      if (card.current) canvas?.reveal(card.current, 'start');
    });
    return () => cancelAnimationFrame(frame);
  }, [fresh, config, canvas]);

  // Run from What's Next?: started once its form is there and what holds
  // it is known, and only once, however often the card is drawn. Held
  // (every PDF a scan Convert PDF can't convert), it is not started, nor
  // later should what holds it change.
  const startNow = useRef<(() => void) | null>(null);
  const autorun = useRef(false);
  useEffect(() => {
    const now = autorunNow({
      asked: !!step.autorun && !autorun.current,
      ready: !!startNow.current,
      hold,
    });
    if (now === 'wait') return;
    autorun.current = true;
    steps?.update(step.id, { autorun: undefined });
    if (now === 'start') startNow.current?.();
  });

  // Of several inputs, those ticked; all of them once it has run, as
  // they were then. A tool with an editor works on one: the first not
  // left out.
  const skipped = step.skipped ?? [];
  const Editor = config?.editor;
  const only = step.inputs.findIndex((_, index) => !skipped.includes(index));
  const isChosen = (index: number) =>
    Editor ? index === only : !skipped.includes(index);
  const chosen = step.inputs.filter((_, index) => isChosen(index));
  // Why its tool holds it for these inputs, and those it leaves out of a
  // run and of its button's count, as its page does (Convert PDF's scans).
  const held = hold?.held ?? null;
  const leftOut = hold?.leftOut ?? [];
  // Where its results will be saved, said by its button before it runs:
  // the core answers for the earlier results it would run on, but for
  // those its tool leaves out.
  const savesTo = useSavesTo(step.toolId, {
    files: [],
    links: [],
    outputs: keptInputs(chosen, leftOut).map(({ source, jobId, index }) => ({
      source,
      jobId,
      index,
    })),
  });

  if (!steps || !tool) return null;
  const values = config
    ? parseValues(config.options, {
        ...withoutSecrets(config.options, step.values),
        ...secrets,
      })
    : null;
  // A toolkit its tool needs for some of these files alone (Convert to
  // PDF's Office files) is offered in place of its button, as on its
  // page: the core would refuse the run without it.
  const names = chosen.map(({ name }) => name);
  const toolkitsMissing = toolkitList
    ? missingToolkits(neededToolkits([], tool.requiresFor, names), toolkitList)
    : [];
  const sounds =
    step.inputs.length > 0 &&
    step.inputs.every((input) => input.kind === 'audio');
  // Run, what it ran on is a record (see runsLock).
  const ran = runsLock(
    step.jobIds.map((id) => allJobs.find((job) => job.id === id)),
  );
  const toggle = (index: number) =>
    steps.update(step.id, {
      skipped: Editor
        ? // Ticking one picks it in place of the other.
          step.inputs
            .map((_, other) => other)
            .filter((other) => other !== index)
        : skipped.includes(index)
          ? skipped.filter((other) => other !== index)
          : [...skipped, index],
    });

  /** Runs it, with `patch` over its values, if given; `again`, only on
   *  the inputs given, putting right the runs named (see Rerun). */
  const run = async (
    patch?: Record<string, SettingValue>,
    again?: { inputs: StepInput[]; runs: readonly string[] },
  ) => {
    if (!config || !values) return;
    const runValues = patch ? withPatch(values, patch) : values;
    if (
      notReady ||
      held ||
      toolkitsMissing.length > 0 ||
      config.blocked?.(runValues)
    ) {
      return;
    }
    // Earlier runs that all failed go once this one is under way, so it is
    // counted alone, and those a run again puts right (see
    // keptAsRunStarts).
    const earlier = keptAsRunStarts(
      step.jobIds,
      step.jobIds.map((id) => allJobs.find((job) => job.id === id)),
      again?.runs,
    );
    const inputs = again?.inputs ?? keptInputs(chosen, leftOut);
    const asked = ask();
    setNotice('');
    try {
      const jobs = await window.tools.run(tool.id, {
        files: [],
        links: [],
        outputs: inputs.map(({ source, jobId, index }) => ({
          source,
          jobId,
          index,
        })),
        values: await withTickets(config.options, runValues),
        attachments: step.attachments,
      });
      noteToolJobs(jobs);
      steps.update(step.id, {
        jobIds: [...jobs.map((job) => job.id), ...earlier],
      });
      addActivity(
        tool.id,
        inputs.map((input) => ({ name: input.name, kind: 'file' })),
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      asked.done();
    }
  };

  // What starts it now, once its form is there (see the effect above).
  startNow.current = config && values ? () => void run() : null;
  // Runs some of its inputs again with other values, from a result's card
  // (see Rerun), whether or not it has run: those of the runs picked. A
  // value given is kept with the step, as one chosen in its options would
  // be, but for a password, which a step never keeps.
  const again: Rerun | null =
    config && values
      ? (patch, which) => {
          if (busy) return;
          const picked = rerunOf(
            step.jobIds.map((id) => allJobs.find((job) => job.id === id)),
            step.inputs,
            which,
          );
          if (picked.files.length === 0) return;
          steps.update(step.id, {
            values: {
              ...step.values,
              ...withoutSecrets(config.options, ownPatch(values, patch)),
            },
          });
          void run(patch, {
            inputs: picked.files,
            runs: picked.runs.map((job) => job.id),
          });
        }
      : null;

  // What it does to what, as a heading: "Compress" and the file's name,
  // the tool's name without the word for its input ("Compress Video" on a
  // video). A tool named otherwise keeps its name: "Replace Audio",
  // "Video to GIF".
  const nouns: Record<string, string> = {
    video: 'Videos?',
    audio: 'Audio',
    image: 'Images?',
    pdf: 'PDFs?',
    document: 'Documents?',
    file: 'Files?',
  };
  const noun = nouns[step.inputs[0]?.kind ?? 'file'];
  const action =
    tool.name.replace(new RegExp(`\\s+(${noun})$`), '') || tool.name;
  const what =
    step.inputs.length === 1 || Editor
      ? (chosen[0] ?? step.inputs[0]).name
      : chosen.length === step.inputs.length
        ? `${step.inputs.length} files`
        : `${chosen.length} of ${step.inputs.length} files`;

  return (
    <StageContext value={step.id}>
      <div className="flex w-132 flex-col">
        <FlowNode
          ref={card}
          icon={tool.icon}
          title={action}
          detail={what}
          // Only until it has run: once under way or done it is part of
          // the workflow's record, like the stages before it.
          beside={
            !ran && (
              <button
                type="button"
                // Not named after its tool: it comes before the step's own
                // button, so finding that button by its tool's word ("Convert")
                // would find this one first.
                aria-label="Remove this step"
                title="Remove this step and the ones made from it"
                onClick={() => steps.remove(step.id)}
                className={iconButton}
              >
                <X size={14} />
              </button>
            )
          }
        >
          {/* What it works on, as every stage shows its files; with an
              editor, only to pick which, among several. */}
          {(!Editor || step.inputs.length > 1) && sounds && (
            // Sounds have no picture: each its own player, as the stage
            // they came from shows them.
            <div className="flex flex-col gap-3">
              {step.inputs.map((input, index) => (
                <StepSound
                  key={`${input.source}:${input.jobId}:${input.index}`}
                  input={input}
                  ticked={isChosen(index)}
                  pickable={step.inputs.length > 1}
                  locked={ran}
                  verb={Editor ? 'Pick' : 'Use'}
                  onToggle={() => toggle(index)}
                />
              ))}
            </div>
          )}
          {(!Editor || step.inputs.length > 1) && !sounds && (
            <div className="rounded-2xl bg-canvas px-4 py-3 shadow-card">
              <MediaStrip
                // Sizes only where the tool is about them (see withSizes).
                items={
                  config?.input.kind === 'drop' && config.input.sizes
                    ? strip
                    : strip.map((item) => ({ ...item, size: undefined }))
                }
                ticked={isChosen}
                locked={ran}
                onToggle={toggle}
                verb={Editor ? 'Pick' : 'Use'}
              />
            </div>
          )}
          {Editor && values && chosen[0] && (
            <Editor
              key={`${chosen[0].jobId}:${chosen[0].index}`}
              media={{
                source: chosen[0].source,
                jobId: chosen[0].jobId,
                index: chosen[0].index,
              }}
              options={config.options}
              values={values}
              onChange={(patch) =>
                steps.update(step.id, { values: { ...step.values, ...patch } })
              }
              locked={ran}
              onHints={setHints}
            />
          )}
          {/* A step kept from before with a tool that has a page of its
              own (a PDF tool's Desk): it is opened in a tab with these
              files, as What's Next? now does. */}
          {config === null && (
            <div className="flex items-center gap-2 px-1">
              <p className="min-w-0 flex-1 text-[13px] text-ink-soft">
                {tool.name} works in a tab of its own.
              </p>
              <button
                type="button"
                onClick={(event) => {
                  // A double click opens it once.
                  if (event.detail <= 1) void openInTab(tool, chosen);
                }}
                className={smallButton}
              >
                Open in {tool.name}
              </button>
            </div>
          )}
        </FlowNode>
        {config && values && (
          <StepHolder
            config={config}
            values={values}
            inputs={chosen}
            onHold={setHold}
          />
        )}
        {/* Its options, button and results, as on a tool's own page. */}
        {config && values && (
          <StepResultHelp key={tool.id} config={config} again={again}>
            {(helpFor) => (
              <RunSection
                tool={tool}
                config={config}
                values={values}
                hints={Editor ? hints : undefined}
                onChange={(key, value) =>
                  config.options[key]?.kind === 'password'
                    ? setSecrets((current) => ({ ...current, [key]: value }))
                    : steps.update(step.id, {
                        values: { ...step.values, [key]: value },
                      })
                }
                onFile={(key, file) =>
                  steps.update(step.id, {
                    attachments: { ...step.attachments, [key]: file },
                  })
                }
                count={countedFiles(chosen.length, leftOut.length)}
                kind={step.inputs[0]?.kind}
                locked={ran}
                // Nothing ticked: nothing to run.
                busy={busy || chosen.length === 0}
                notice={notice}
                onRun={() => void run()}
                held={notReady ? notReadyNote(tool.name) : null}
                heldByFiles={held}
                reason={
                  !notReady &&
                  toolkitsMissing.length > 0 && (
                    <ToolkitNeeded
                      toolkits={toolkitsMissing}
                      files={filesNeeding(
                        tool.requiresFor,
                        names,
                        toolkitsMissing.map(({ id }) => id),
                      )}
                      total={names.length}
                    />
                  )
                }
                ids={step.jobIds}
                media={
                  (Editor || config.preview) && chosen[0]
                    ? {
                        source: chosen[0].source,
                        jobId: chosen[0].jobId,
                        index: chosen[0].index,
                      }
                    : null
                }
                // A preview without an editor is of every file it will run on.
                files={
                  Editor
                    ? undefined
                    : chosen.map(({ source, jobId, index }) => ({
                        source,
                        jobId,
                        index,
                      }))
                }
                attachments={step.attachments}
                engineFiles={engineFiles(chosen, step.attachments ?? {})}
                helpFor={helpFor}
                savesTo={savesTo}
              />
            )}
          </StepResultHelp>
        )}
      </div>
      <Branches parent={step.id} />
    </StageContext>
  );
}

/**
 * What a step's tool adds to its results' cards (see
 * StandardTool.useResultHelp), given to `children`: in a component of its
 * own, as the tool's form, which has the hook, loads after the step is
 * first drawn. A step's files are an earlier run's results, which the
 * page doesn't read, so none are given.
 */
function StepResultHelp({
  config,
  again,
  children,
}: {
  config: StandardTool<Options>;
  again: Rerun | null;
  children: (helpFor?: (job: ToolJob) => ResultHelp | null) => ReactNode;
}) {
  return children(config.useResultHelp?.(NO_FILES, again));
}

/**
 * What a step's tool knows of the inputs it will run on themselves (see
 * StandardTool.useHeld and useLeftOut), told to `onHold` as it changes: in
 * a component of its own, as the tool's form, which has the hooks, loads
 * after the step is first drawn. A tool with neither says nothing holds it
 * at once.
 */
function StepHolder({
  config,
  values,
  inputs,
  onHold,
}: {
  config: StandardTool<Options>;
  values: Record<string, SettingValue>;
  inputs: readonly StepInput[];
  onHold: (hold: StepHold) => void;
}) {
  const refs = inputs.map(({ source, jobId, index }): MediaRef => ({
    source,
    jobId,
    index,
  }));
  const held = config.useHeld ? config.useHeld(values, refs) : null;
  const leftOut = config.useLeftOut?.(values, refs) ?? NO_KEYS;
  const leftOutKey = leftOut.join('\n');
  useEffect(() => {
    onHold({ held, leftOut: leftOutKey ? leftOutKey.split('\n') : [] });
  }, [held, leftOutKey, onHold]);
  return null;
}

/** None left out, the same each time. */
const NO_KEYS: readonly string[] = [];

/** No files, the same each time. */
const NO_FILES: readonly MediaRef[] = [];

/** A picture and length for each file a step can work on, by output. */
const previews = new Map<string, Promise<FilePreview | null>>();

/** An earlier output's picture and length: a download's thumbnail, or a
 *  frame of a tool's video. No picture for one without (audio, a PDF). */
function previewOf(input: StepInput) {
  const key = `${input.source}:${input.jobId}:${input.index}`;
  let found = previews.get(key);
  if (!found) {
    found = (
      input.source === 'download'
        ? window.downloader
            .preview(input.jobId)
            .then((thumbnail) => ({ thumbnail, duration: null }))
        : window.tools.preview(input.jobId)
    ).catch(() => null);
    previews.set(key, found);
  }
  return found;
}

/** A step's inputs as the strip shows them, their size (and a download's
 *  length) from the job that made them. */
function useStripItems(inputs: StepInput[]): MediaItem[] {
  const downloads = useDownloads();
  const runs = useAllJobs();
  return inputs.map((input) => ({
    key: `${input.source}:${input.jobId}:${input.index}`,
    name: input.name,
    kind: input.kind,
    duration:
      input.source === 'download'
        ? downloads.find((job) => job.id === input.jobId)?.duration
        : undefined,
    size:
      input.source === 'download'
        ? downloads.find((job) => job.id === input.jobId)?.fileSize
        : // A run's size is its first output's.
          input.index === 0
          ? runs.find((job) => job.id === input.jobId)?.outputSize
          : undefined,
    preview: () => previewOf(input),
  }));
}
