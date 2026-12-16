import { type ReactNode, useEffect, useState } from 'react';

import {
  type AudioFileInfo,
  soundDetails,
} from 'offlane-core/shared/audioTracks';
import { type FileKind, fileKindOf } from 'offlane-core/shared/fileKinds';
import type { ToolJob } from 'offlane-core/shared/tools';
import type { FilePreview } from 'offlane-core/shared/types';
import {
  type AppIcon,
  File as FileIcon,
  FilePdf,
  FilePenLine,
  FileText,
  Image,
  Music,
  Video,
} from '../components/icons';
import { formatBytes } from '../downloads';
import { usePdfCover } from '../pdf/usePdfCover';
import { tools } from '../tools';
import { FlowNotice, type FlowTone } from './Flow';
import { useToolJobs } from './jobs';
import { AudioPlayer } from './AudioPlayer';
import { toolFile } from './PlayerModal';
import {
  HelpLines,
  type ResultHelp,
  ResultCard,
  revealLabel,
} from './ResultCard';
import type { ResultRef } from 'offlane-core/shared/results';
import { copyResult, trashResult } from './resultOut';
import { Results } from './Results';
import { LiveText, RunTextResult } from './TextResult';
import { textKindOf } from 'offlane-core/shared/textResult';
import type { ResultGroup } from './rounds';
import type { StepInput } from './steps';
import { type CardWords, cardLines, cardNote, statusLine } from './jobLines';
import { madeLabel, warnedLabel, warnedTone, wordedKind } from './verbs';
import { renamedTitle } from 'offlane-core/shared/rename/run';

/**
 * What a workflow step's runs came to, as the link down to them says it:
 * spinning while any is under way, then how many are done.
 */
export function runStatus(
  states: { active: boolean; done: boolean; progress: number | null }[],
  verb = 'Working',
): { label: string; tone: FlowTone } {
  const active = states.filter((state) => state.active);
  const done = states.filter((state) => state.done).length;
  if (active.length > 0) {
    const progress = active.length === 1 ? active[0].progress : null;
    return {
      label:
        states.length > 1
          ? `${verb} · ${done} of ${states.length} done`
          : progress === null
            ? `${verb}…`
            : `${verb} · ${Math.floor(progress)}%`,
      tone: 'busy',
    };
  }
  if (done === 0) return { label: 'Didn’t finish', tone: 'failed' };
  return {
    label: done === states.length ? 'Done' : `${done} of ${states.length} done`,
    tone: 'done',
  };
}

const isActive = (job: ToolJob) =>
  job.status === 'queued' || job.status === 'running';

/**
 * A tool's runs in a workflow, on its page or as a later step: the shared
 * results section (see Results.tsx), a card each. Every tool's results come
 * from here, so a new tool needs nothing of its own to show them.
 */
export function JobResults({
  toolId,
  ids,
  verb,
  action,
  heading,
  helpFor,
  leftOut,
  words,
}: {
  toolId: string;
  ids: string[];
  /** What is said under them of files added that their run left out. */
  leftOut?: string[];
  /** What the page knows of each result beyond what the core said (see
   *  ResultHelp), or null for nothing. */
  helpFor?: (job: ToolJob) => ResultHelp | null;
  /** What its tool adds to what the cards say (see CardWords). */
  words?: CardWords;
  /** Its group's name, among several (see Results). */
  heading?: { title: string; detail?: string };
  /** What a run does, while it runs: Compressing. */
  verb?: string;
  /** The button that started them (Mute Video), so once done the link
   *  can say what they made: 2 Videos Muted. */
  action?: string;
}) {
  const jobs = useToolJobs(toolId).filter((job) => ids.includes(job.id));
  const status = runStatus(
    jobs.map((job) => ({
      active: isActive(job),
      done: job.status === 'done',
      progress: job.status === 'running' ? job.progress : null,
    })),
    verb,
  );
  // Once nothing is under way, what was made, rather than just Done.
  const made = jobs.filter((job) => job.status === 'done');
  const allDone = made.length === jobs.length;
  // A run can be done with nothing saved: the kind is that of a file made.
  const first = made.find((job) => job.outputs.length > 0)?.outputs[0];
  // All done, it counts the files made: one run of Extract Audio can make
  // several ("2 Audio Files Extracted"). Only those of that kind: a video
  // and its subtitles are one video.
  const files = made
    .flatMap((job) => job.outputs)
    .filter((file) => first && fileKindOf(file) === fileKindOf(first)).length;
  // A run its page warns of was done, but not as all well: never "File
  // Converted" over a result that may hold little of what was asked for.
  const warned = made.filter((job) => {
    const help = helpFor?.(job);
    return !!(help?.warning || help?.warned);
  }).length;
  const label =
    status.tone === 'done' && warned > 0
      ? warnedLabel(warned, jobs.length, made.length)
      : status.tone === 'done' && action && first
        ? madeLabel(
            action,
            wordedKind(fileKindOf(first)),
            allDone ? files : made.length,
            allDone ? files : jobs.length,
          )
        : null;

  return (
    <Results
      status={{
        label: label ?? status.label,
        // Some done and some failed is amber too: never the green of all
        // gone well.
        tone: warnedTone(status.tone, warned, jobs.length - made.length),
      }}
      heading={heading}
      from={tools.find((tool) => tool.id === toolId)}
      below={
        leftOut &&
        leftOut.length > 0 && <FlowNotice>{leftOut.join(' ')}</FlowNotice>
      }
      items={jobs.map((job) => ({
        id: job.id,
        active: isActive(job),
        outputs: job.status === 'done' ? outputsOf(job) : [],
        render: (next) => (
          <JobCard
            job={job}
            next={next}
            help={helpFor?.(job) ?? undefined}
            words={words}
          />
        ),
      }))}
    />
  );
}

/**
 * A page's results run more than once (Change It): each run's group under
 * its own heading, the newest first. One group shows as it always has.
 */
export function GroupedResults({
  toolId,
  groups,
  verb,
  action,
  helpFor,
  words,
}: {
  toolId: string;
  groups: ResultGroup[];
  verb?: string;
  action?: string;
  helpFor?: (job: ToolJob) => ResultHelp | null;
  words?: CardWords;
}) {
  if (groups.length <= 1) {
    return (
      <JobResults
        toolId={toolId}
        ids={groups[0]?.ids ?? []}
        verb={verb}
        action={action}
        helpFor={helpFor}
        leftOut={groups[0]?.leftOut}
        words={words}
      />
    );
  }
  return groups.map((group) => (
    <JobResults
      key={group.ids[0]}
      toolId={toolId}
      ids={group.ids}
      verb={verb}
      action={action}
      helpFor={helpFor}
      leftOut={group.leftOut}
      words={words}
      heading={{ title: group.title, detail: group.settings }}
    />
  ));
}

/** A finished run's files, as a later step's inputs. */
const outputsOf = (job: ToolJob): StepInput[] =>
  job.outputs.map((name, index) => ({
    source: 'tool',
    jobId: job.id,
    index,
    name,
    kind: fileKindOf(name),
  }));

const kindIcons: Record<FileKind, AppIcon> = {
  video: Video,
  audio: Music,
  image: Image,
  pdf: FilePdf,
  document: FileText,
  file: FileIcon,
};

/**
 * How much smaller a compressing tool made its input, as a share of it.
 * Only for tools that exist to make files smaller, once both sizes are
 * known.
 */
function savingsOf(job: ToolJob) {
  const { inputSize: before, outputSize: after } = job;
  if (!job.toolId.startsWith('compress-') || !before || after === undefined) {
    return null;
  }
  const change = Math.round((1 - after / before) * 100);
  return change > 0
    ? `${change}% smaller`
    : change < 0
      ? `${-change}% larger`
      : 'Same size';
}

/** A run's card: what it made (or is making), on the shared ResultCard. */
function JobCard({
  job,
  next,
  help,
  words,
}: {
  job: ToolJob;
  next: ReactNode;
  help?: ResultHelp;
  words?: CardWords;
}) {
  const api = window.tools;
  const done = job.status === 'done';
  // Done can mean nothing was saved (already as small as it gets): then
  // the card is the input's, with nothing to play or show.
  const saved = done && job.outputs.length > 0;
  const name = saved ? job.outputs[0] : job.input;
  const kind = fileKindOf(name);
  // A picture of what it made: the video it came from's, if that was
  // downloaded, or a frame, the picture itself, an album's cover (see the
  // main process).
  const [preview, setPreview] = useState<FilePreview | null>(null);
  useEffect(() => {
    if (!done) return;
    let live = true;
    void api
      .preview(job.id)
      .then((found) => live && setPreview(found))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, done, job.id]);
  // A PDF shows its first page, as the PDF screens show it: what made it
  // has no picture of its own for it.
  const cover = usePdfCover(job.id, saved && kind === 'pdf');
  // A GIF plays too, in the GIF player.
  const gif = saved && /\.gif$/i.test(name);
  const playable = saved && (kind === 'video' || gif);

  const details = done
    ? [
        name.match(/\.([a-z0-9]+)$/i)?.[1]?.toUpperCase(),
        // A GIF's frames, once its preview has counted them.
        preview?.frames !== undefined && `${preview.frames} frames`,
        job.outputs.length > 1 && `${job.outputs.length} files`,
        job.outputSize !== undefined && formatBytes(job.outputSize),
        savingsOf(job),
      ]
        .filter(Boolean)
        .join(' · ')
    : statusLine(job);
  // What the core noted of it, or why it failed: on a line of its own on
  // the card, as it is a sentence or two (in its tool's lines, see
  // cardLines); after the details where they are shown otherwise.
  const note = cardNote(job);
  const detailsWithNote = [details, note].filter(Boolean).join(' · ');

  // A finished sound is its own player, in place of the card; a run that
  // made several (Extract Audio's tracks) is a player for each, with What's
  // Next? (for them all) under the last.
  if (saved && kind === 'audio') {
    return (
      <div className="flex flex-col gap-3">
        {job.outputs.map((output, index) => (
          <AudioResult
            key={output}
            job={job}
            index={index}
            next={index === job.outputs.length - 1 ? next : undefined}
          />
        ))}
      </div>
    );
  }

  // Files renamed in place: how many, with Undo until it is used.
  if (done && job.renamed !== undefined) {
    return (
      <ResultCard
        icon={FilePenLine}
        title={renamedTitle(job.renamed)}
        details={[job.input, job.note].filter(Boolean).join(' · ')}
        action={
          job.canUndo
            ? { label: 'Undo', run: () => undoRename(job.id) }
            : {
                label: revealLabel,
                run: () => void api.reveal(job.id).catch(() => {}),
              }
        }
        onMenu={() => void jobMenu(job, false, () => {})}
        next={next}
      />
    );
  }

  // Text (a transcript, a summary) shows its words on its card.
  if (saved && job.outputs.length === 1 && textKindOf(name)) {
    return (
      <div className="flex flex-col gap-2">
        <RunTextResult
          job={job}
          details={detailsWithNote}
          onMenu={() => void jobMenu(job, false, () => {})}
          next={next}
        />
        {help && (
          <div className="flex flex-col items-start gap-2 rounded-2xl bg-canvas px-4 py-2.5 shadow-card">
            <HelpLines help={help} />
          </div>
        )}
      </div>
    );
  }

  const card = (
    <ResultCard
      thumbnail={preview?.thumbnail ?? cover}
      page={!preview?.thumbnail && cover !== null}
      icon={kindIcons[kind]}
      duration={preview?.duration}
      title={name}
      details={details}
      note={cardLines(job, words)}
      help={isActive(job) ? undefined : help}
      failed={job.status === 'failed'}
      progress={job.status === 'running' ? job.progress : undefined}
      play={
        playable
          ? {
              file: toolFile(job.id),
              title: name,
              ...(gif && { gif: () => api.gifBytes(job.id) }),
            }
          : undefined
      }
      action={
        isActive(job)
          ? { label: 'Cancel', run: () => void api.cancel(job.id) }
          : saved
            ? { label: revealLabel, run: () => void api.reveal(job.id) }
            : undefined
      }
      onMenu={(play) => void jobMenu(job, playable, play)}
      next={next}
      result={saved ? { source: 'tool', id: job.id } : undefined}
    />
  );
  // What it has made so far, as it runs: a transcript's words. The card
  // stays where it is in the tree as they come and go, so the focus on its
  // Cancel stays too.
  return (
    <div className="flex flex-col gap-2">
      {card}
      {job.status === 'running' && job.partial && (
        <LiveText text={job.partial} />
      )}
    </div>
  );
}

/** A sound's details as its card shows them: "M4A · AAC · Stereo ·
 *  48 kHz · 192 kbps · 1.2 MB" (see soundDetails). */
const cardDetails = (output: string, info: AudioFileInfo | null) => [
  ...soundDetails(output.match(/\.([a-z0-9]+)$/i)?.[1] ?? '', info),
  info?.size ? formatBytes(info.size) : null,
];

/**
 * A finished sound: its own player, in place of the card, with what it is
 * read from the file (type, codec, channels, sample rate, bitrate, size),
 * then the run's note. A run that made several (Extract Audio's tracks) is
 * one of these for each, with What's Next? (for them all) under the last.
 */
function AudioResult({
  job,
  index,
  next,
}: {
  job: ToolJob;
  index: number;
  next: ReactNode;
}) {
  const output = job.outputs[index];
  const [info, setInfo] = useState<AudioFileInfo | null>(null);
  useEffect(() => {
    let live = true;
    window.media
      .audioInfo({ source: 'tool', jobId: job.id, index })
      .then((found) => live && setInfo(found))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [job.id, index]);
  const details = [
    ...cardDetails(output, info),
    // Its size until the file is read: the run's, for a run of one file.
    !info && job.outputs.length === 1 && job.outputSize !== undefined
      ? formatBytes(job.outputSize)
      : null,
    index === 0 && job.note,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <AudioPlayer
      file={toolFile(job.id, index)}
      title={output}
      details={details}
      next={next}
      onMenu={() => void jobMenu(job, false, () => {}, index)}
      result={{ source: 'tool', id: job.id, index }}
    />
  );
}

/** A run's menu: Play for one that plays, then the rest. Given an `index`
 *  they act on that file it made; else Open and Show in Finder on its first,
 *  Copy and Move to Trash on them all. */
async function jobMenu(
  job: ToolJob,
  playable: boolean,
  onPlay: () => void,
  index?: number,
) {
  const api = window.tools;
  const active = isActive(job);
  const saved = job.status === 'done' && job.outputs.length > 0;
  // Files renamed in place are the person's own: shown, and renamed back,
  // never opened as a result nor moved to the Trash.
  const renamed = job.status === 'done' && job.renamed !== undefined;
  const choice = await window.app.contextMenu([
    ...(playable ? [{ id: 'play', label: 'Play' }] : []),
    ...(renamed
      ? [{ id: 'undo', label: 'Undo Rename', enabled: !!job.canUndo }]
      : []),
    { id: 'open', label: 'Open in Default App', enabled: saved },
    { id: 'reveal', label: revealLabel, enabled: saved || renamed },
    { id: 'copy', label: 'Copy', enabled: saved },
    { id: 'cancel', label: 'Cancel', enabled: active },
    null,
    { id: 'remove', label: 'Remove from List', enabled: !active },
    { id: 'trash', label: 'Move to Trash…', enabled: saved },
  ]);
  const result: ResultRef = {
    source: 'tool',
    id: job.id,
    ...(index !== undefined && { index }),
  };
  if (choice === 'copy') copyResult(result);
  if (choice === 'trash') trashResult(result);
  if (choice === 'play') onPlay();
  if (choice === 'open') void api.open(job.id, index);
  if (choice === 'reveal') void api.reveal(job.id, index);
  if (choice === 'undo') undoRename(job.id);
  if (choice === 'cancel') void api.cancel(job.id);
  if (choice === 'remove') void api.remove(job.id);
}

/** Renames back what a run renamed: what it did comes back as the run's
 *  note, on its card, so the answer itself isn't needed here. */
const undoRename = (id: string) => {
  window.tools.undo(id).catch((error: unknown) => {
    console.error('Undo didn’t work:', error);
  });
};
