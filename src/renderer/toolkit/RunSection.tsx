import type { ReactNode } from 'react';

import type { FileKind } from 'offlane-core/shared/fileKinds';
import type { MediaRef, SavedFile } from 'offlane-core/shared/types';
import {
  type Options,
  type OptionValues,
  type SettingValue,
  type ToolJob,
  inBar,
} from 'offlane-core/shared/tools';
import type { EngineFiles } from 'offlane-core/shared/media/engines';
import { missingToolkits } from 'offlane-core/shared/toolkits';
import { useToolkits } from '../toolkits';
import { chosenEngine, useEngineOffers } from './engines';
import { cardWords } from './jobLines';
import { FlowLink, FlowNode, FlowNotice } from './Flow';
import { GroupedResults, JobResults } from './JobList';
import { useAllJobs } from './jobs';
import type { ResultGroup } from './rounds';
import type { ResultHelp } from './ResultCard';
import { withOwnHints } from './optionHints';
import { OptionsBar } from './OptionsBar';
import { optionsShownFor } from './rawOptions';
import type { OptionHints, StandardTool } from './standardTool';
import type { Tool } from './types';
import { countedAction, progressive, wordedKind } from './verbs';

// Kept here too, where the pages have always found it.
export { runsLock } from './runLock';

/**
 * Everything after a workflow's input, the same on a tool's page and on a
 * later step, so the two can't drift apart and a new tool gets it all:
 *
 * - the tool's options as a step of their own, linked from the input with
 *   a "<Tool> Options" chip (with none, the button just follows the
 *   input), and its button, saying how many of what it runs on;
 * - a preview of what it will make, for a tool that has one (see
 *   StandardTool.preview), between the options and the button, until it
 *   has run;
 * - once run, the options kept as a record, and the results (see
 *   JobResults), with What's Next.
 */
export function RunSection<O extends Options>({
  tool,
  config,
  values,
  hints,
  onChange,
  onReset,
  onFile,
  count,
  kind,
  locked,
  busy,
  notice,
  onRun,
  held,
  heldByFiles,
  reason,
  shortcut,
  focusAction,
  ids,
  groups,
  media,
  files,
  attachments,
  engineFiles,
  helpFor,
  savesTo,
}: {
  tool: Tool;
  config: StandardTool<O>;
  values: OptionValues<O>;
  /** Its editor's words beside the choices (see OptionHints). */
  hints?: OptionHints;
  onChange: (key: keyof O & string, value: SettingValue) => void;
  /** Puts the settings back to their defaults, when they aren't. */
  onReset?: () => void;
  onFile: (key: keyof O & string, file: File) => void;
  /** How many files it will run on, and of what kind, for its button
   *  ("Mute 2 Videos"); its plain action for a link or a recording. */
  count?: number;
  kind?: FileKind;
  /** Run: options kept as they were chosen, and no button. */
  locked: boolean;
  /** Holds the button: starting, or nothing to run on. */
  busy: boolean;
  notice: string;
  onRun: () => void;
  /** Why the button is held whatever the values: the tool isn't ready. */
  held?: string | null;
  /** Why its tool holds the button by what it read of the files
   *  themselves (see StandardTool.useHeld): the way on is then another, so
   *  the button is drawn as a quiet one. */
  heldByFiles?: string | null;
  /** Shown in place of the button: why this Mac can't run it (see
   *  ReasonCard). */
  reason?: ReactNode;
  /** Its key, shown on the button: only a page's first stage has one. */
  shortcut?: string;
  /** The button takes the focus as it first shows, so ↵ runs it. */
  focusAction?: boolean;
  /** Its runs, for the results. */
  ids: string[];
  /** Its runs in groups, one for each time it was run (see rounds.ts), in
   *  place of `ids`. */
  groups?: ResultGroup[];
  /** The file its editor shows, for its preview (see StandardTool.preview);
   *  for a tool without one, the first file it will run on. */
  media?: MediaRef | null;
  /** Every file it will run on, for its preview; `media` alone if none. */
  files?: MediaRef[];
  /** The file chosen for each file option, for its preview. */
  attachments?: Record<string, File | SavedFile>;
  /** The names of what it runs on, which its engines may not all read. */
  engineFiles?: EngineFiles;
  /** What the page knows of each result beyond what the core said. */
  helpFor?: (job: ToolJob) => ResultHelp | null;
  /** Where its results will be saved, said under its button (see
   *  SavesTo.tsx); null while not known. */
  savesTo?: string | null;
}) {
  const { action, preview } = config;
  // Those for camera RAW files alone show only while there is one.
  const options = optionsShownFor(config.options, engineFiles?.inputs ?? []);
  // Values it can't run with hold the button, saying why.
  const blocked = locked
    ? null
    : (held ?? heldByFiles ?? config.blocked?.(values) ?? null);
  // What its Engine option lists, if it has one.
  const engineOffers = useEngineOffers(tool.id, engineFiles);
  // What the tool adds to its results' cards, with the engine it runs on:
  // its options are fixed while a run is under way, so it is that run's.
  const words = cardWords(
    config,
    chosenEngine(config.options, values, engineOffers),
  );
  // A preview is made by FFmpeg whatever the engine (macOS's has no way
  // to give one frame), so it isn't shown while a toolkit the tool names
  // is missing: on macOS's engine alone, the tool runs without it.
  const toolkits = useToolkits();
  const previewable =
    !toolkits || missingToolkits(tool.requires, toolkits).length === 0;
  const Preview = previewable ? preview?.view : undefined;
  // The runs its cards show, for its preview, which needn't say again
  // what one of them says.
  const allJobs = useAllJobs();
  const shownIds = groups ? groups.flatMap((group) => group.ids) : ids;
  const runs = allJobs.filter((job) => shownIds.includes(job.id));
  const hasOptions = Object.keys(options).some((key) =>
    inBar(options, key, values),
  );
  const label =
    config.actionLabel?.(values) ??
    (count !== undefined && kind
      ? countedAction(action, count, wordedKind(kind))
      : action);

  return (
    <>
      {/* A tool with its own list has its options and button there. */}
      {(hasOptions || !locked) && !config.list && (
        <>
          {hasOptions ? (
            <FlowLink label={`${tool.name} Options`} tone="info" />
          ) : (
            <div aria-hidden className="h-6" />
          )}
          <FlowNode>
            <OptionsBar
              options={options}
              values={values}
              hints={withOwnHints(config.hints, hints)}
              onChange={onChange}
              onReset={onReset}
              onFile={onFile}
              action={label}
              busy={busy || blocked !== null}
              heldBecause={blocked}
              heldQuiet={!locked && !held && !!heldByFiles}
              inPlaceOfAction={reason}
              savesTo={savesTo}
              engineOffers={engineOffers}
              toolId={tool.id}
              disabled={locked}
              onRun={onRun}
              shortcut={shortcut}
              focusAction={focusAction}
              // What it will make, before the button that makes it; gone
              // once run, as the result then shows it.
              beforeAction={
                Preview &&
                preview &&
                media &&
                !locked && (
                  <>
                    <FlowLink label={preview.label} tone="info" />
                    <FlowNode>
                      <Preview
                        toolId={tool.id}
                        media={media}
                        files={files ?? [media]}
                        attachments={attachments ?? {}}
                        values={values}
                        runs={runs}
                      />
                    </FlowNode>
                  </>
                )
              }
            />
            {/* Under the button, centred as it is, as is where it saves. */}
            <FlowNotice centred>{notice || blocked}</FlowNotice>
          </FlowNode>
        </>
      )}

      {/* Marks the results, for ⌘⇧K, and takes no room of its own. */}
      <div data-results className="contents">
        {groups ? (
          <GroupedResults
            toolId={tool.id}
            groups={groups}
            verb={progressive(action)}
            action={action}
            helpFor={helpFor}
            words={words}
          />
        ) : (
          <JobResults
            toolId={tool.id}
            ids={ids}
            verb={progressive(action)}
            action={action}
            helpFor={helpFor}
            words={words}
          />
        )}
      </div>
    </>
  );
}
