import {
  type ComponentType,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import type {
  ListShown,
  Options,
  OptionValues,
  SettingValue,
  ToolJob,
} from 'offlane-core/shared/tools';
import {
  engineOption,
  isShown,
  summarizeOptions,
} from 'offlane-core/shared/tools';
import { refusalNote, splitByKind } from '../../shared/acceptFiles';
import { addActivity } from '../history';
import type { MediaRef, SavedFile } from 'offlane-core/shared/types';
import { savedFileOf, useSession } from '../sessions';
import { StartAfreshContext } from '../freshPage';
import {
  OpenSeededContext,
  useTabPage,
  useTabRequest,
  useTabState,
  useTabView,
} from '../tabState';
import { AskOver } from '../components/StopRunsDialog';
import { startOverWords, UNSAVED_KEY } from '../components/tabWork';
import { handBackShown } from 'offlane-core/shared/launcher/window';
import { HandBack } from './HandBack';
import { CloudUpload, Link2, Mic } from '../components/icons';
import { DropZone, type Item, nameOf } from './DropZone';
import { ChangeIt, ClearButton, FlowNode, FlowNotice, StartOver } from './Flow';
import type { Input } from './inputs';
import { GroupedResults } from './JobList';
import { RunSection, runsLock } from './RunSection';
import {
  countedFiles,
  filesToRun,
  keptFiles,
  leftOutOf,
  pastTense,
} from './verbs';
import { isToolJobGone, noteToolJobs, runStatuses, useAllJobs } from './jobs';
import { LinkField } from './LinkField';
import { invalidLink, toLink } from './links';
import { Recorder, formatClock, recordChoice, useRecording } from './Recorder';
import { addItems, pageTakes } from './pageDrops';
import {
  chosenEngine,
  engineFiles,
  engineReason,
  useEngineOffers,
} from './engines';
import {
  ffmpegTakesSound,
  toolkitsForRun,
} from 'offlane-core/shared/media/engines';
import { missingToolkits } from 'offlane-core/shared/toolkits';
import { useToolkits } from '../toolkits';
import { ToolkitNeeded } from './ToolkitNeeded';
import { filesNeeding, heldBy, neededToolkits } from './readiness';
import { ReasonCard } from './ReasonCard';
import {
  secondEngine,
  secondEngineLabel,
} from 'offlane-core/shared/engineDownloads';
import {
  dismissToolDownload,
  openDownloadSheet,
  openEngineSheet,
  useToolDownload,
} from '../engines/downloads';
import { EngineProgress } from '../engines/EngineProgress';
import { useMacReason, useReadyIds } from './ready';
import type { Reason } from 'offlane-core/shared/helper/reasons';
import type { EngineOffer } from 'offlane-core/shared/engines';
import { Refused } from './Refused';
import { RevealResult } from './RevealResult';
import { changeIt, keptAsRunStarts, type Round, resultGroups } from './rounds';
import {
  focusBackTo,
  focusResultNow,
  focusRunOnOpen,
  RESULT_FOCUS,
  resultFocusSpent,
  isRunKey,
  mustChoose,
  OVERLAYS,
  RUN_SHORTCUT,
} from './runKeys';
import { useCoreAway } from '../coreState';
import { StartAnew } from './StartAnew';
import { SaveAsRecipe } from '../recipes/SaveAsRecipe';
import { ToolLayout } from './ToolLayout';
import { usePageInput } from './usePageInput';
import type { ToolPage } from './types';
import type { ResultHelp } from './ResultCard';
import { cardWords } from './jobLines';
import { heldValues, useToolForm, withTickets } from './useToolForm';
import { type Rerun, ownPatch, rerunOf, withPatch } from './rerun';
import { refreshRememberedSettings } from '../rememberedSettings';
import { type SavesToInputs, useSavesTo } from './SavesTo';

/** A standard tool's page, carrying the config it was made from. */
export type StandardToolPage = ToolPage & { config: StandardTool<Options> };

/**
 * A tool with a page of its own (a PDF tool's Desk) that can still be a
 * later step on a canvas, with a plain form there: its options, as they
 * are run, beside the button.
 */
export type SteppedToolPage = ToolPage & { step: StandardTool<Options> };

/** `page`, which is used as a later step with the form `step`. */
export function withStep<O extends Options>(
  page: ToolPage,
  step: StandardTool<O>,
): SteppedToolPage {
  return Object.assign(page, { step: step as StandardTool<Options> });
}

/** How a standard tool's page is laid out and what its button says. */
export type StandardTool<O extends Options> = {
  input: Input;
  options: O;
  /** Label of the action button. */
  action: string;
  /**
   * The button's words for these values, in place of `action` counted by
   * files ("Mute 2 Videos"), for a tool whose count is something else:
   * Extract Audio's "Extract 2 Tracks". Its verb is still `action`'s.
   */
  actionLabel?: (values: OptionValues<O>) => string;
  /**
   * Shown in place of the file once one is added, to set the options on
   * it by hand, as Trim Video's timeline sets Start and End (see
   * TrimEditor). A tool with an editor works on one file at a time, on its
   * own page and as a later step.
   */
  editor?: ComponentType<ToolEditorProps>;
  /**
   * Shown in place of the files once some are added, for a tool that works
   * on all of them together and shows each one's outcome before it runs,
   * as Batch Rename's rename list does. It sets the options marked
   * `inList`, may put the files in order, and has the button itself.
   */
  list?: ComponentType<ToolListProps>;
  /**
   * A step after the options showing what the tool will make, before it is
   * run, as Video to GIF's "GIF Preview" shows the GIF (its handler must
   * `preview`). For a tool with an editor, on the file it shows; gone
   * once the tool has run, as the result is then there to see.
   */
  preview?: { label: string; view: ComponentType<ToolPreviewProps> };
  /**
   * Why the tool can't run with these values, or null when it can: the
   * button is held and the reason shown under it, as Clean Up Audio does
   * with every cleaning step turned off.
   */
  blocked?: (values: OptionValues<O>) => string | null;
  /**
   * Why this Mac can't run the tool with these values yet, past what its
   * manifest needs, as Transcribe's language not yet downloaded: shown in
   * place of the button as the Mac's reasons are, with the card's Download
   * doing `onDownload`. A hook: called on every render of the page.
   */
  useReason?: (values: OptionValues<O>) => ToolReason | null;
  /**
   * Words beside an option's choices that are so whatever the files, as
   * Convert Spreadsheet's Format says which formats make a file for each
   * sheet. An editor's words for the same choice take their place.
   */
  hints?: OptionHints;
  /**
   * Why the button is held by what is known of the files themselves, read
   * as they are added, or null when it isn't: Convert PDF holds it while
   * every PDF is a scan it can't convert. Said under the button. Undefined
   * while it isn't known yet: a step started from What's Next? waits for
   * it. A hook, called on every render of the page with the files added,
   * or of a step with the earlier run's results it works on.
   */
  useHeld?: (
    values: OptionValues<O>,
    files: readonly MediaRef[],
  ) => string | null | undefined;
  /**
   * The files added that its run leaves out, and its button's count with
   * it ("Convert 2 PDFs" for three, one a scan), each as refKey names it,
   * from what is known of the files themselves: Convert PDF leaves out a
   * scan it can't convert, as its run on it would only fail. Never every
   * file (see keptFiles, keptInputs). A hook, called on every render of the
   * page with the files added, or of a step with its inputs.
   */
  useLeftOut?: (
    values: OptionValues<O>,
    files: readonly MediaRef[],
  ) => readonly string[];
  /**
   * What is said under a run's results of a file it left out (see
   * useLeftOut), by its name: Convert PDF's "scan.pdf was left out: it’s
   * a scan with no text." Else that it was left out, and no more.
   */
  leftOutNote?: (name: string) => string;
  /**
   * What the page knows of each of its results beyond what the core said
   * (see ResultHelp): a warning, and a button for what to do about it, as
   * Convert PDF's Make Searchable PDF for a scan. A hook, called on every
   * render of the page with the files added, and with `again` (see Rerun)
   * while it has files, for a button that runs some of them again with
   * other values; it gives what to say of a run, or null for nothing.
   */
  useResultHelp?: (
    files: readonly MediaRef[],
    again: Rerun | null,
  ) => (job: ToolJob) => ResultHelp | null;
  /**
   * The core's note on a finished run in lines of their own, where its
   * sentences are about different things: Convert PDF's note on scans
   * with a text layer, apart from its note on page breaks, so the two
   * don't read as one. Without it the note is one paragraph.
   */
  noteLines?: (note: string) => readonly string[];
  /**
   * What a run's card says while it runs on the file named `input` with
   * `engine` (null without an Engine option, or while it isn't known), or
   * null for nothing: Extract Text says a PDF read by macOS can take a few
   * minutes, as its progress moves seldom.
   */
  runningNote?: (input: string, engine: EngineOffer | null) => string | null;
  /**
   * Values its files call for, from their names and the values now; null
   * for none. Convert Spreadsheet's Format moves off the format its files
   * are already in. Asked as files are added or taken out, before it has
   * run, and used only while no option has been changed by hand.
   */
  fit?: (
    names: readonly string[],
    values: OptionValues<O>,
  ) => Partial<OptionValues<O>> | null;
};

/** What a tool's own `useReason` gives. */
export type ToolReason = { reason: Reason; onDownload?: () => void };

/** What a tool's preview step (see StandardTool.preview) is given. */
export type ToolPreviewProps = {
  toolId: string;
  /** The file the editor shows; for a tool without one, the first file. */
  media: MediaRef;
  /** Every file it will run on, in order: only `media` for an editor. */
  files: MediaRef[];
  /** The file chosen for each file option, by the option's key. */
  attachments: Record<string, File | SavedFile>;
  /** The tool's option values, as they would be run. */
  values: Record<string, SettingValue>;
  /** The runs whose cards show under it, none before any run: what a
   *  card already says, a preview needn't say again. */
  runs: readonly ToolJob[];
};

/**
 * Words an editor adds to an option's choices, by option key and then by
 * choice, from what it knows of the file: Resize Video's "→ 608 × 1080"
 * beside a size a portrait video only fits inside.
 */
export type OptionHints = Record<string, Record<string, string>>;

/** What a tool's editor (see StandardTool.editor) is given. */
export type ToolEditorProps = {
  /** The file it works on, once the main process knows it. */
  media: MediaRef | null;
  /** The tool's options, for the choices it works with. */
  options: Options;
  /** The tool's option values, which it shows and sets. */
  values: Record<string, SettingValue>;
  /** Sets some of the options at once. */
  onChange: (patch: Record<string, SettingValue>) => void;
  /** Run: shown as the record of what was done, not changed. */
  locked: boolean;
  /** Sets the words shown beside the options' choices (see OptionHints). */
  onHints: (hints: OptionHints) => void;
  /** Tells the page whether the editor holds changes a run hasn't saved
   *  yet, so closing the tab or starting over asks first. */
  onUnsaved?: (held: boolean) => void;
};

/** What a tool's list (see StandardTool.list) is given. */
export type ToolListProps = {
  /** The files added, in the order they were added or put in. */
  items: Item[];
  onItemsChange: (items: Item[]) => void;
  options: Options;
  values: Record<string, SettingValue>;
  /** Sets some of the options at once. */
  onChange: (patch: Record<string, SettingValue>) => void;
  /** Run: shown as the record of what was done, not changed. */
  locked: boolean;
  /** Why the button is held whatever the list says, or null. */
  held: string | null;
  /** A run is starting. */
  busy: boolean;
  onRun: () => void;
  /** What holds the button from what the list shows ("Nothing to
   *  rename"), or null: ⌘↵ is held with it. */
  onHeld: (reason: string | null) => void;
  /** The button's key, to show on it. */
  shortcut: string;
  /** Gives how to tell what the list shows for its files as a run starts,
   *  however it is started, for the run to be held to (see ListShown); or
   *  null once it can't. */
  onShown: (get: (() => ListShown) | null) => void;
};

/** A dropped or picked file as an editor names it: by its token. */
function useMediaRef(item: Item | undefined): MediaRef | null {
  const [ref, setRef] = useState<MediaRef | null>(null);
  useEffect(() => {
    setRef(null);
    if (!item || typeof item === 'string') return;
    let live = true;
    savedFileOf(item)
      .then((saved) => live && setRef({ source: 'file', token: saved.token }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [item]);
  return ref;
}

/** Every dropped or picked file as a preview names them, for a tool that
 *  shows one without an editor (see StandardTool.preview); none otherwise. */
function useMediaRefs(items: Item[], wanted: boolean): MediaRef[] {
  const [refs, setRefs] = useState<MediaRef[]>([]);
  useEffect(() => {
    // The last list stays until the new one is known, so the preview
    // doesn't blink away as a file is added.
    if (!wanted) return setRefs([]);
    let live = true;
    const files = items.filter((item) => typeof item !== 'string');
    Promise.all(files.map(savedFileOf))
      .then((saved) => {
        if (live) {
          setRefs(saved.map(({ token }) => ({ source: 'file', token })));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [items, wanted]);
  return refs;
}

const inputSteps = {
  drop: { title: 'Add Files', icon: CloudUpload },
  link: { title: 'Link', icon: Link2 },
  record: { title: 'Recording', icon: Mic },
} as const;

/**
 * The page most tools use, as a workflow: what to work on (files, a link or
 * a recording); once there is something, the tool's options and its action;
 * once it has run, the results, each with the tools it can go on to. A tool
 * with no handler yet says so. Its files, link, options and runs are kept
 * with the tab, and so is a finished recording; one still being made stops
 * when its tab is left.
 */
export function standardTool<O extends Options>(
  config: StandardTool<O>,
): StandardToolPage {
  const page: ToolPage = function StandardToolPage({ tool }) {
    const { input, options, action, editor: Editor, list: List } = config;
    const [values, setValue, resetValues, fitValues, startValuesAgain] =
      useToolForm(options, tool.id);
    const page = useTabPage();
    const [items, setItems] = useTabState<Item[]>('items', []);
    /** The file picked for each file option, kept with the tab (sessions
     *  save Files by reference). */
    const [attachments, setAttachments] = useTabState<
      Record<string, File | SavedFile>
    >('attachments', {});
    const [link, setLink] = useTabState('link', '');
    // The files added, as main names them: for its preview, and for what
    // the page reads of them itself (see StandardTool.useHeld).
    const files = useMediaRefs(
      items,
      !!(config.preview || config.useHeld || config.useResultHelp) &&
        !config.editor,
    );
    const ownHeld = config.useHeld?.(values, files) ?? null;
    const leftOut = config.useLeftOut?.(values, files) ?? [];
    const [notice, setNotice] = useTabState('notice', '');
    const [busy, ask] = useTabRequest('run');
    const [hints, setHints] = useState<OptionHints>({});
    /** What the tool's list says holds its button (see ToolListProps). */
    const [listHeld, setListHeld] = useState<string | null>(null);
    /** What the tool's list shows of its files, asked as a run starts. */
    const listShown = useRef<(() => ListShown) | null>(null);
    const setListShown = useCallback((get: (() => ListShown) | null) => {
      listShown.current = get;
    }, []);
    /** Files refused for their kind, with none added: said with where else
     *  they could go. */
    const [refusal, setRefusal] = useState<{
      note: string;
      files: Item[];
    } | null>(null);
    /** The kinds of file it takes: its manifest's, or its input's. */
    const accepts =
      tool.accepts ?? (input.kind === 'drop' ? [input.files] : []);
    /** Some files it was given aren't of a kind it takes: said, and with
     *  none added, where they could go instead. */
    const refuse = (refused: Item[], added: number) => {
      const note = refusalNote(
        tool.name,
        accepts,
        refused.flatMap((item) => nameOf(item) ?? []),
        added,
        // A tool that takes only some files of its kinds says which, in
        // its drop zone's words.
        tool.extensions && input.kind === 'drop' ? input.formats : undefined,
      );
      if (added > 0) {
        setRefusal(null);
        setNotice(note);
      } else setRefusal({ note, files: refused });
    };
    /** The runs started from this tab: the workflow's results. */
    const [own, setOwn] = useTabState<string[]>('jobs', []);
    const recording = useRecording();
    // A tool with no back end yet still opens, says so, and holds its
    // button; until that is known, it shows as it always has.
    const readyIds = useReadyIds();
    // One that needs what this Mac can't do says why, in place of its
    // button, with what to do about it.
    // With an Engine option, only the engine chosen can hold it back:
    // another may run where macOS's can't.
    const macReason = useMacReason(tool);
    // What it runs on, by name: an engine may not read all of it. A file
    // option hidden by the others isn't used, so it holds nothing back.
    const named = engineFiles(
      input.kind === 'record' ? [recording.file] : items,
      Object.fromEntries(
        Object.entries(attachments).filter(([key]) =>
          isShown(options, key, values),
        ),
      ),
    );
    const offers = useEngineOffers(tool.id, named);
    const ofEngine = engineReason(options, values, offers);
    // The tool's own, once the Mac's and the engine's let it run.
    const ownReason = config.useReason?.(values) ?? null;
    const hold = heldBy(
      tool.name,
      readyIds !== null && !readyIds.has(tool.id),
      (ofEngine === undefined ? macReason : ofEngine) ??
        ownReason?.reason ??
        null,
    );
    // The toolkits the engine chosen for these files needs and hasn't: the
    // page itself is held back by them only for a tool with no Engine
    // option (see useMissingToolkits), as macOS's engine needs none. Those
    // a tool needs only for some files are asked for here too, once one of
    // them is chosen, as the core refuses a run on it without them.
    const toolkitList = useToolkits();
    const engine = chosenEngine(options, values, offers);
    const engineToolkits = engine
      ? toolkitsForRun(tool.requires ?? [], engine, named, offers ?? [])
      : [];
    const toolkitsMissing =
      hold === null && toolkitList
        ? missingToolkits(
            neededToolkits(engineToolkits, tool.requiresFor, named.inputs),
            toolkitList,
          )
        : [];
    // Said by name when only some of its files need them, and not its
    // engine: those can be taken out, and the rest run.
    const missingIds = toolkitsMissing.map((toolkit) => toolkit.id);
    const needingFiles = engineToolkits.some((id) => missingIds.includes(id))
      ? []
      : filesNeeding(tool.requiresFor, named.inputs, missingIds);
    const notReady = hold !== null || toolkitsMissing.length > 0;
    const unready = hold?.kind === 'soon' ? hold.note : null;
    const reason = hold?.kind === 'mac' ? hold.reason : null;
    const onDownload =
      reason && reason === ownReason?.reason ? ownReason.onDownload : undefined;
    // Its Engine option, if it has one: a second engine is offered where
    // the one chosen can't run, and an engine downloaded from this page is
    // switched to once it is here.
    const engineSetting = engineOption(options);
    const chooseEngine = (id: string) => {
      if (engineSetting) {
        setValue(engineSetting[0] as keyof typeof options & string, id);
      }
    };
    // Not while the Mac is still being asked: it may well run on macOS.
    const second =
      reason && reason === ofEngine && reason.code !== 'checking' && offers
        ? secondEngine(offers)
        : null;
    const secondButton = second
      ? {
          ...secondEngineLabel(second),
          onPress: () => {
            if (second.ready) chooseEngine(second.id);
            else {
              openEngineSheet({
                area: second.area,
                id: second.id,
                toolId: tool.id,
              });
            }
          },
        }
      : undefined;
    // A download asked for here, or one under way while it can't run,
    // shown in the reason card's place.
    const toolDownload = useToolDownload(
      tool.id,
      engineSetting?.[1].area ?? null,
      offers,
      reason !== null,
      chooseEngine,
    );
    const downloadCard = (fill: boolean) =>
      toolDownload && (
        <EngineProgress
          offer={toolDownload.offer}
          language={toolDownload.language}
          download={toolDownload.download}
          fill={fill}
          onTryAgain={() =>
            void openDownloadSheet({
              area: toolDownload.offer.area,
              id: toolDownload.offer.id,
              ...(toolDownload.language !== undefined && {
                language: toolDownload.language,
              }),
              toolId: tool.id,
            })
          }
          onDismiss={() => dismissToolDownload(tool.id)}
        />
      );
    const allJobs = useAllJobs();
    // A run removed from the list is no longer this workflow's: it drops
    // out of the results and of how its session stands.
    const kept = own.filter((id) => !isToolJobGone(id));
    useEffect(() => {
      if (kept.length !== own.length) setOwn(kept);
    });
    const runs = runStatuses(own);
    // Saved to History from its first action on: files added, or a link
    // run. A recording isn't kept, so a recording tool has no session to
    // open again.
    const session = useSession(
      tool.id,
      (held) => {
        if (input.kind === 'record') return null;
        const items = held<Item[]>('items', []);
        const link = held('link', '');
        const first = input.kind === 'link' ? link : items[0];
        if (!first) return null;
        const name =
          typeof first === 'string'
            ? first.replace(/^https?:\/\//, '')
            : first.name;
        const count = input.kind === 'drop' ? items.length : 1;
        return {
          title: count > 1 ? `${name} and ${count - 1} more` : name,
          summary: summarizeOptions(options, heldValues(options, held)).join(
            ' · ',
          ),
          preview: items.find((item) => typeof item !== 'string') ?? null,
          jobs: runStatuses(held('jobs', [])),
          doing: 'In progress',
          done: pastTense(action),
        };
      },
      Object.values(runs).join(),
    );

    // Opened from another app in the launcher: once run, it offers to go
    // back there (see HandBack), with the newest result that is done.
    const handBackTo = useTabView<string>('handBack').read();
    const lastDone = kept.find((id) => runs[id] === 'done');

    // Run, what it ran on is part of its record (see runsLock), until
    // Change It opens it to run again. Each run's results are kept in a
    // group of their own, with the settings it was run with (see rounds.ts).
    const [rounds, setRounds] = useTabState<Round[]>('rounds', []);
    const [changing, setChanging] = useTabState('changing', false);
    const ownJobs = kept.map((id) => allJobs.find((job) => job.id === id));
    const locked = runsLock(ownJobs) && !changing;
    const groups = resultGroups(kept, rounds);
    const change = changeIt(ownJobs, changing);

    // What its files call for (see StandardTool.fit), asked again as they
    // change, until it has first run: from then on its values are what it
    // ran with.
    // The options put back for want of files (see changeItems) are nothing
    // it ran with, so the next files are asked about again.
    const fit = config.fit;
    const fitAgain = useRef(false);
    const fileNames = named.inputs.join('\n');
    useEffect(() => {
      if (!fit || (kept.length > 0 && !fitAgain.current)) return;
      const patch = fit(named.inputs, values) ?? {};
      const changed = Object.entries(patch).filter(
        (entry): entry is [string, SettingValue] =>
          entry[1] !== undefined && entry[1] !== values[entry[0]],
      );
      if (changed.length > 0) fitValues(Object.fromEntries(changed));
      // Only when the files change: a value changed by hand stays.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fileNames]);

    // Where the focus goes once the control it was on has gone: to the
    // first result once a run started here has ended, and to the options
    // once Change It opens them. Never away from where someone put it, and
    // without scrolling: the canvas brings it into view itself when the
    // keyboard is in use. A run's result is brought into view on its own
    // once it has ended (see RevealResult), as it may sit below the window.
    const focusNext = useRef<'result' | 'options' | null>(null);
    /** Where the focus was as the latest run started: it goes back there
     *  when the run's result has nothing to take it (see RESULT_FOCUS). */
    const focusFrom = useRef<Element | null>(null);
    /** How many runs were started on the page while it was open: the
     *  newest is brought into view once it has ended (see RevealResult). */
    const [runsStarted, setRunsStarted] = useState(0);
    const newest = groups[0]?.ids ?? [];
    const settled =
      newest.length > 0 &&
      newest.every((id) => {
        const job = allJobs.find((candidate) => candidate.id === id);
        return !!job && job.status !== 'queued' && job.status !== 'running';
      });
    useEffect(() => {
      const focused = document.activeElement;
      const focusFree = !focused || focused === document.body;
      if (focusNext.current === 'options' && !locked) {
        focusNext.current = null;
        if (!focusFree) return;
        document
          .querySelector<HTMLElement>(
            'main [role="menubar"] > button:not(:disabled), main [data-run-button]',
          )
          ?.focus({ preventScroll: true });
      } else {
        const pending = focusNext.current === 'result';
        const move = focusResultNow({ pending, settled, focusFree });
        // Once the run has ended, the wait is over, moved or not: it never
        // takes the focus later from where someone put it since.
        if (resultFocusSpent({ pending, settled })) {
          focusNext.current = null;
          const from = focusFrom.current;
          focusFrom.current = null;
          if (!move) return;
          const first = document.querySelector('main [data-result]');
          const target =
            RESULT_FOCUS.map((selector) =>
              first?.querySelector<HTMLElement>(selector),
            ).find(Boolean) ??
            focusBackTo(from, document.querySelector('main [data-run-button]'));
          if (target instanceof HTMLElement) {
            target.focus({ preventScroll: true });
          }
        }
      }
    });

    const ready =
      input.kind === 'drop'
        ? items.length > 0
        : input.kind === 'link'
          ? link.trim().length > 0
          : recording.state === 'done' && recording.file !== null;

    // Where its results will be saved, said by its button before it runs:
    // the core answers for what it would run on now.
    const linkAsked = input.kind === 'link' ? toLink(link) : null;
    const savesToAsk: SavesToInputs | null = !ready
      ? null
      : input.kind === 'record'
        ? { files: recording.file ? [recording.file] : [], links: [] }
        : input.kind === 'link'
          ? { files: [], links: linkAsked ? [linkAsked] : [] }
          : {
              // Only those the run will be given: never a file it leaves
              // out (see StandardTool.useLeftOut).
              files: filesToRun(
                items.filter((item) => typeof item !== 'string'),
                files,
                leftOut,
              ),
              links: items.filter((item) => typeof item === 'string'),
            };
    const savesTo = useSavesTo(tool.id, savesToAsk);

    /** Notes what it ran on in Recents: its files, or `only` those of them
     *  run again (see Rerun). */
    const record = (only?: readonly (File | SavedFile)[]) =>
      addActivity(
        tool.id,
        input.kind === 'record'
          ? [
              {
                name: `Recording (${formatClock(recording.seconds)})`,
                kind: 'recording',
              },
            ]
          : input.kind === 'link'
            ? [{ name: link, kind: 'link' }]
            : (only ?? items).map((item) =>
                typeof item === 'string'
                  ? { name: item, kind: 'link' }
                  : { name: item.name, kind: 'file', size: item.size },
              ),
      );

    /** A run being started: a second press, however it comes, waits. */
    const starting = useRef(false);
    /** Runs it, with `patch` over its values, if given (see Rerun). */
    const run = async (patch?: Record<string, SettingValue>) => {
      const runValues = patch ? withPatch(values, patch) : values;
      if (!ready || locked || notReady || config.blocked?.(runValues)) return;
      if (ownHeld) return;
      if (List && listHeld) return;
      if (starting.current || busy) return;
      starting.current = true;
      try {
        await start(runValues);
      } finally {
        starting.current = false;
      }
    };
    /** Starts a run with `values`: on its files, or, `again`, only on
     *  those given, putting right the runs named (see Rerun). */
    const start = async (
      values: OptionValues<O>,
      again?: { files: (File | SavedFile)[]; runs: readonly string[] },
    ) => {
      const links = again
        ? []
        : input.kind === 'link'
          ? [toLink(link)]
          : items.filter((item) => typeof item === 'string');
      if (links.includes(null)) return setNotice(invalidLink);
      // What the list shows now, with the values of this same moment: a key
      // typed while the run is being sent is in neither.
      const shown = List ? listShown.current?.() : undefined;
      // Earlier runs that all failed go once this one is under way, so it
      // is counted alone, and those a run again puts right (see
      // keptAsRunStarts).
      const stays = new Set(keptAsRunStarts(kept, ownJobs, again?.runs));
      // Where the focus is as it starts, before its button goes, for it to
      // go back to should the result have nothing to take it.
      const focused = document.activeElement;
      const startedFrom = focused === document.body ? null : focused;
      session.record();
      const asked = ask();
      /** Other files were chosen, or taken out, since: the run is still the
       *  page's, but they wait for theirs, and nothing is said of it. */
      const others = () =>
        input.kind === 'drop' && page.values.get('items') !== items;
      try {
        const added = items.filter((item) => typeof item !== 'string');
        const given = again
          ? again.files
          : input.kind === 'record'
            ? recording.file
              ? [recording.file]
              : []
            : await withoutLeftOut(added, leftOut);
        // Said under its results, so a file added and not run is
        // accounted for. Not of a run again on some of them: the others
        // were run before.
        const leftOutNotes =
          input.kind === 'record' || again
            ? []
            : leftOutOf(added, given).map((file) =>
                config.leftOutNote
                  ? config.leftOutNote(file.name)
                  : `${file.name} was left out.`,
              );
        const jobs = await window.tools.run(tool.id, {
          files: given,
          links: links as string[],
          values: await withTickets(options, values),
          attachments,
          ...(shown && { shown }),
        });
        noteToolJobs(jobs);
        fitAgain.current = false;
        // What it ran with is what the next new page of it starts from.
        refreshRememberedSettings();
        record(again?.files);
        const gone = (id: string) => kept.includes(id) && !stays.has(id);
        setOwn((current) => [
          ...jobs.map((job) => job.id),
          ...current.filter((id) => !gone(id)),
        ]);
        focusNext.current = 'result';
        focusFrom.current = startedFrom;
        setRunsStarted((count) => count + 1);
        setRounds((current) => [
          {
            ids: jobs.map((job) => job.id),
            settings: summarizeOptions(options, values).join(' · '),
            ...(leftOutNotes.length > 0 && { leftOut: leftOutNotes }),
          },
          ...current.filter((round) => !round.ids.every(gone)),
        ]);
        // Its session may have gone with its files.
        session.record();
        if (others()) return setChanging(true);
        setChanging(false);
        setNotice('');
      } catch (error) {
        if (others()) return;
        setNotice(error instanceof Error ? error.message : String(error));
      } finally {
        asked.done();
      }
    };

    // ⌘↵ from anywhere on the page runs it, when its button would: only
    // the page in front has a listener, as only its tab's page is there.
    // The latest run, as this render sees it, so what was just typed in an
    // option counts.
    const runKey = useRef(run);
    runKey.current = run;
    // Nothing runs while Offlane's core is away.
    const coreAway = useCoreAway();
    const canRun =
      ready &&
      coreAway === null &&
      !locked &&
      !busy &&
      !notReady &&
      !ownHeld &&
      !config.blocked?.(values) &&
      !(List && listHeld);
    /** Runs again some of its runs' files (see Rerun): whether or not
     *  what it ran is kept as a record, as that is what it puts right. */
    const runAgain = async (
      patch: Record<string, SettingValue>,
      which: (job: ToolJob) => boolean,
    ) => {
      const runValues = withPatch(values, patch);
      if (busy || coreAway !== null || notReady) return;
      if (config.blocked?.(runValues) || starting.current) return;
      const again = rerunOf(
        ownJobs,
        items.filter((item) => typeof item !== 'string'),
        which,
      );
      if (again.files.length === 0) return;
      // Kept, as a value chosen by hand would be.
      for (const [key, value] of Object.entries(ownPatch(values, patch))) {
        setValue(key as keyof typeof options & string, value);
      }
      starting.current = true;
      try {
        await start(runValues, {
          files: again.files,
          runs: again.runs.map((job) => job.id),
        });
      } finally {
        starting.current = false;
      }
    };
    // What its results' cards add (see StandardTool.useResultHelp), with a
    // way to run some of its files again with other values, while it has
    // files to run.
    const helpFor = config.useResultHelp?.(
      files,
      ready && input.kind === 'drop'
        ? (patch, which) => void runAgain(patch, which)
        : null,
    );
    useEffect(() => {
      if (!canRun) return;
      const onKey = (event: KeyboardEvent) => {
        if (!isRunKey(event, document.querySelector(OVERLAYS) !== null)) {
          return;
        }
        event.preventDefault();
        void runKey.current();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [canRun]);

    // Opened from the launcher with its files: if nothing is to be chosen
    // first, the button takes the focus, so ↵ runs it. Once only: coming
    // back to the tab leaves the focus be.
    const [opened, setOpened] = useTabState('opened', false);
    const [focusRun] = useState(() =>
      focusRunOnOpen({
        opened,
        ready,
        locked,
        blocked: notReady || !!config.blocked?.(values) || !!ownHeld,
        editor: !!Editor || !!List,
        choose: mustChoose(options, values),
      }),
    );
    useEffect(() => {
      if (!opened) return;
      setOpened(false);
      // Files given it from elsewhere are checked as dropped ones are. A
      // session opened again is never: what it ran on stays.
      if (input.kind !== 'drop') return;
      const { accepted, refused } = splitByKind(
        items,
        nameOf,
        accepts,
        tool.extensions,
      );
      if (refused.length === 0) return;
      setItems(accepted);
      refuse(refused, accepted.length);
      // Once, as it opens.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [opened, setOpened]);

    // What its editor holds changes to that a run hasn't saved (the file's
    // name), kept with the tab, so closing it asks first (see busyTabs.ts),
    // and so does Start Over, which would lose them too.
    const [unsavedWork, setUnsavedWork] = useTabState<string | null>(
      UNSAVED_KEY,
      null,
    );
    const [askingStartOver, setAskingStartOver] = useState<(() => void) | null>(
      null,
    );
    // The page is drawn anew, as a new tab would show it: what the options,
    // the editor or anything else here held for this file goes with it.
    const startAfresh = useContext(StartAfreshContext);
    const startOver = () => {
      session.reset();
      recording.carryLeftover();
      startAfresh?.();
    };

    const step = inputSteps[input.kind];
    const count = items.length;
    // A tool with an editor shows it in place of its one file.
    const editing = Editor && typeof items[0] === 'object' ? items[0] : null;
    const editingName = editing?.name ?? null;
    const onUnsaved = useCallback(
      (held: boolean) => setUnsavedWork(held ? editingName : null),
      [editingName, setUnsavedWork],
    );
    const media = useMediaRef(editing ?? undefined);
    // A preview without an editor is of every file it will run on.
    const startOverShown = ready || own.length > 0;
    // A tool with a list shows it in place of the files once there are some.
    const listing = !!List && input.kind === 'drop' && items.length > 0;

    /** Changes the files. With the last taken out, the options are as a new
     *  page has them again: they were chosen for those files, not for the
     *  next ones. Its results stay. */
    const changeItems = (next: Item[]) => {
      setItems(next);
      if (next.length > 0 || items.length === 0) return;
      startValuesAgain();
      setAttachments({});
      fitAgain.current = true;
    };

    // A drop anywhere on the page, or ⌘V outside a field, adds as the drop
    // zone does. Once what it has is kept as it is (it has run, a run is
    // starting, or its editor has a file open), they aren't added: it
    // offers to start a new one with them instead.
    const openSeeded = useContext(OpenSeededContext);
    const [offer, setOffer] = useState<Item[] | null>(null);
    const give = (given: Item[], note: string) => {
      const how = pageTakes({
        files: input.kind === 'drop',
        locked,
        busy,
        editing: !!editing,
      });
      if (how === 'none') return;
      if (how === 'offer') {
        setRefusal(null);
        return setOffer(given);
      }
      setOffer(null);
      const { next, refused, added } = addItems(items, given, {
        single: !!Editor,
        accepts,
        extensions: tool.extensions,
        nameOf,
      });
      if (next) {
        setRefusal(null);
        setItems(next);
        // Adding files starts the session, and puts it in the URL.
        session.record();
        setNotice(note);
      } else if (note) setNotice(note);
      if (refused.length > 0) refuse(refused, added);
    };
    usePageInput({
      files: input.kind === 'drop',
      folders: input.kind === 'drop' && !!input.folders,
      links: input.kind === 'link',
      onItems: give,
      onLink: (url) => {
        if (input.kind === 'link' && !locked && !busy) {
          setLink(url);
          setNotice('');
        }
      },
      onNotice: setNotice,
    });
    // An empty drop zone says what it wants itself, so its step has no
    // label row until something is added (or Start Over has work to clear).
    const bare = input.kind === 'drop' && count === 0 && !startOverShown;

    return (
      <ToolLayout tool={tool} wide={!!Editor || !!List}>
        <FlowNode
          icon={step.icon}
          title={
            bare ? undefined : input.kind === 'link' ? input.label : step.title
          }
          detail={
            input.kind === 'drop' && count > 0
              ? editing
                ? editing.name
                : `${count} ${count === 1 ? 'item' : 'items'}`
              : undefined
          }
          aside={
            startOverShown && (
              <>
                {change !== 'hidden' && (
                  <ChangeIt
                    held={change === 'held'}
                    onClick={() => {
                      setOffer(null);
                      setNotice('');
                      setChanging(true);
                      focusNext.current = 'options';
                    }}
                  />
                )}
                <SaveAsRecipe
                  toolId={tool.id}
                  values={values}
                  ran={Object.values(runs).includes('done')}
                />
                {handBackTo !== undefined &&
                  handBackShown(handBackTo, Object.values(runs)) && (
                    <HandBack name={handBackTo} jobId={lastDone} />
                  )}
                <StartOver
                  onClick={startOver}
                  ask={
                    unsavedWork
                      ? (go) => setAskingStartOver(() => go)
                      : undefined
                  }
                />
              </>
            )
          }
        >
          {input.kind === 'link' && (
            <LinkField
              input={input}
              value={link}
              onChange={(value) => {
                setLink(value);
                setNotice('');
              }}
              onSubmit={() => void run()}
              readOnly={locked}
              trailing={
                link &&
                !locked && (
                  <ClearButton
                    onClick={() => {
                      setLink('');
                      setNotice('');
                    }}
                  />
                )
              }
            />
          )}
          {input.kind === 'drop' && Editor && editing && (
            <Editor
              media={media}
              options={options}
              values={values}
              onChange={(patch) => {
                for (const [key, value] of Object.entries(patch)) {
                  setValue(key as keyof typeof options & string, value);
                }
              }}
              locked={locked}
              onHints={setHints}
              onUnsaved={onUnsaved}
            />
          )}
          {List && listing && (
            <>
              <List
                items={items}
                onItemsChange={(next) => {
                  setOffer(null);
                  changeItems(next);
                }}
                options={options}
                values={values}
                onChange={(patch) => {
                  for (const [key, value] of Object.entries(patch)) {
                    setValue(key as keyof typeof options & string, value);
                  }
                }}
                locked={locked}
                held={unready}
                busy={busy}
                onRun={() => void run()}
                onHeld={setListHeld}
                onShown={setListShown}
                shortcut={RUN_SHORTCUT}
              />
              <FlowNotice>{notice}</FlowNotice>
            </>
          )}
          {input.kind === 'drop' && !editing && !listing && (
            <DropZone
              single={!!Editor}
              pageDrops
              input={input}
              items={items}
              locked={locked}
              accepts={accepts}
              extensions={tool.extensions}
              onRefused={refuse}
              onItemsChange={(next) => {
                setRefusal(null);
                setOffer(null);
                changeItems(next);
                // Adding files starts the session, and puts it in the URL.
                if (next.length > items.length) session.record();
              }}
              onNotice={setNotice}
            />
          )}
          {input.kind === 'record' && (
            <Recorder
              input={input}
              recording={recording}
              choice={recordChoice(options, input.choice, values, setValue)}
              locked={locked}
            />
          )}
          {offer && (
            <StartAnew
              files={offer}
              onStart={() => {
                setOffer(null);
                openSeeded(`/${tool.id}`, { items: offer, opened: true });
              }}
            />
          )}
          {!ready &&
            (refusal ? (
              <Refused
                note={refusal.note}
                files={refusal.files}
                toolId={tool.id}
              />
            ) : (
              <>
                <FlowNotice>{notice || recording.error || unready}</FlowNotice>
                {downloadCard(true) ||
                  (reason && (
                    <ReasonCard
                      reason={reason}
                      fill
                      onDownload={onDownload}
                      second={secondButton}
                    />
                  ))}
              </>
            ))}
        </FlowNode>

        {/* Its options, button and results: the same on every tool's page
            and every later step (see RunSection). */}
        {ready && (
          <RunSection
            tool={tool}
            config={config}
            values={values}
            hints={editing ? hints : undefined}
            onChange={setValue}
            onReset={resetValues}
            onFile={(key, file) =>
              setAttachments((current) => ({ ...current, [key]: file }))
            }
            count={
              input.kind === 'drop'
                ? countedFiles(items.length, leftOut.length)
                : undefined
            }
            kind={input.kind === 'drop' ? input.files : undefined}
            locked={locked}
            busy={busy}
            notice={notice}
            onRun={() => void run()}
            held={unready}
            heldByFiles={ownHeld}
            helpFor={helpFor}
            reason={
              downloadCard(false) ||
              (reason ? (
                <ReasonCard
                  reason={reason}
                  onDownload={onDownload}
                  second={secondButton}
                />
              ) : (
                toolkitsMissing.length > 0 && (
                  <ToolkitNeeded
                    toolkits={toolkitsMissing}
                    files={needingFiles}
                    total={named.inputs.length}
                    // On macOS's engine, only speech in a file macOS can't
                    // open needs one.
                    because={
                      engine?.kind === 'macos'
                        ? ffmpegTakesSound(named.inputs)
                        : null
                    }
                  />
                )
              ))
            }
            shortcut={RUN_SHORTCUT}
            focusAction={focusRun}
            ids={own}
            groups={groups}
            media={media ?? files[0] ?? null}
            files={media ? [media] : files}
            attachments={attachments}
            engineFiles={named}
            savesTo={savesTo}
          />
        )}
        {!ready && (
          <GroupedResults
            toolId={tool.id}
            groups={groups}
            action={action}
            helpFor={helpFor}
            words={cardWords(config, engine)}
          />
        )}
        <RevealResult run={runsStarted} settled={settled} />
        {askingStartOver && unsavedWork && (
          <AskOver
            {...startOverWords(unsavedWork)}
            onConfirm={() => {
              setAskingStartOver(null);
              askingStartOver();
            }}
            onCancel={() => setAskingStartOver(null)}
          />
        )}
      </ToolLayout>
    );
  };
  // Kept with the page, so a step in a chain can show the same form.
  return Object.assign(page, { config: config as StandardTool<Options> });
}

/**
 * The files a run is given: those added, but for the ones its tool leaves
 * out (see StandardTool.useLeftOut), named by their saved files' tokens.
 * Every one of them, should what they are not be known.
 */
async function withoutLeftOut(
  files: (File | SavedFile)[],
  leftOut: readonly string[],
): Promise<(File | SavedFile)[]> {
  if (leftOut.length === 0) return files;
  try {
    const saved = await Promise.all(files.map(savedFileOf));
    return keptFiles(files, saved, leftOut);
  } catch {
    return files;
  }
}

/** Past tenses of the verbs tools' buttons start with. */
