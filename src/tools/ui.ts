// Everything a tool's page.tsx and its screens use, in one place, so a tool
// folder imports from here and not from around the app. Renderer only: a
// handler.ts imports from ./backend instead.
export * from '../renderer/components/icons';
export { ToolLayout } from '../renderer/toolkit/ToolLayout';
// The canvas a tool page is drawn on: `reveal` glides something into view.
export { CanvasFoot, useCanvas } from '../renderer/toolkit/Canvas';
export {
  ClearButton,
  FlowLink,
  FlowNode,
  FlowNotice,
  GoButton,
  StartOver,
  StepsFollow,
} from '../renderer/toolkit/Flow';
export { DropZone, type Item } from '../renderer/toolkit/DropZone';
export { LinkField } from '../renderer/toolkit/LinkField';
export {
  Recorder,
  type RecordState,
  type Recording,
  formatClock,
  useRecording,
  useStopwatch,
} from '../renderer/toolkit/Recorder';
export { OptionsBar } from '../renderer/toolkit/OptionsBar';
export { useSavesTo } from '../renderer/toolkit/SavesTo';
// Why a tool that transcribes can't yet, with Download for a language; and
// the same for a tool that hears speech on macOS's engine beside its own.
export {
  useMacSpeechReason,
  useSpeechLanguageReason,
} from '../renderer/toolkit/speechLanguage';
export { summarizeOptions } from 'offlane-core/shared/tools';
export { refKey } from '../renderer/toolkit/verbs';
export { useDraft } from '../renderer/drafts';
export { StartAfreshContext } from '../renderer/freshPage';
export { savedFileOf, useSession } from '../renderer/sessions';
export { JobResults, runStatus } from '../renderer/toolkit/JobList';
export { NextStepNode, NextSteps } from '../renderer/toolkit/NextSteps';
export type { StepInput } from '../renderer/toolkit/steps';
export {
  isToolJobGone,
  useConnected,
  useToolJobs,
} from '../renderer/toolkit/jobs';
export { useToolForm } from '../renderer/toolkit/useToolForm';
export { invalidLink, toLink } from '../renderer/toolkit/links';
export * from '../renderer/toolkit/inputs';
export * as styles from '../renderer/toolkit/styles';
export {
  standardTool,
  withStep,
  type ToolEditorProps,
  type ToolPreviewProps,
  type ToolListProps,
} from '../renderer/toolkit/standardTool';
export type { Rerun } from '../renderer/toolkit/rerun';
// A pop-up button with a macOS-style menu, for a tool's own controls.
export { SelectMenu } from '../renderer/toolkit/SelectMenu';
export {
  AudioTrimEditor,
  GifClipEditor,
  TrimEditor,
  WaveTrack,
} from '../renderer/toolkit/TrimEditor';
// Engines a tool uses without an Engine option of its own, and their
// download.
export {
  manageEngines,
  useAreaOffers,
  useEngineOffers,
} from '../renderer/toolkit/engines';
export { openEngineSheet } from '../renderer/engines/downloads';
export { ResizeEditor } from '../renderer/toolkit/ResizeEditor';
export { RotateEditor } from '../renderer/toolkit/RotateEditor';
export { AspectEditor } from '../renderer/toolkit/AspectEditor';
export { CropEditor } from '../renderer/toolkit/CropEditor';
export { SpeedEditor } from '../renderer/toolkit/SpeedEditor';
export { AudioTrackPicker } from '../renderer/toolkit/AudioTrackPicker';
export { GifPreview } from '../renderer/toolkit/GifPreview';
// A picture as it is and as it would be made, with a handle between.
export { BeforeAfter } from '../renderer/toolkit/BeforeAfter';
// A picture shown whole, wherever it came from, and a picture on
// a backdrop as the core saves it: Mark Up Image and Add Backdrop.
export {
  useEditorPicture,
  type EditorPicture,
} from '../renderer/toolkit/editorPicture';
// An editor's video, and what is under it: where it has played to and its
// play button.
export {
  PlayButton,
  PlayClock,
  useEditorPlayback,
  useEditorVideo,
  VideoWaiting,
} from '../renderer/toolkit/editorVideo';
export { BackdropFrame } from '../renderer/toolkit/BackdropView';
// What Cut by Words shows until its file's words are read.
export {
  type Loaded,
  toolButton,
  WordsWaiting,
} from '../renderer/cutWords/Waiting';
// A tool's own preview step: what it will make, from the handler itself.
export { useToolPreview } from '../renderer/toolkit/toolPreview';
export { noPreview, previewError } from '../renderer/toolkit/previewTries';
export type { Tool, ToolPage, ToolPageProps } from '../renderer/toolkit/types';
export { ProgressBar } from '../renderer/components/ProgressBar';
export { useTabRequest, useTabState } from '../renderer/tabState';
export {
  downloadNote,
  downloadsNow,
  formatBytes,
  isDownloadGone,
  noteDownloads,
  useDownloads,
} from '../renderer/downloads';
export { useToolkit } from '../renderer/toolkits';
export { addActivity } from '../renderer/history';

// The in-app player, for a finished download or a tool's output.
export {
  PlayerModal,
  downloadFile,
  toolFile,
  type PlayerFile,
} from '../renderer/toolkit/PlayerModal';
// A finished sound's result card, which plays it in place.
export { AudioPlayer } from '../renderer/toolkit/AudioPlayer';

// A round checkbox for picking among thumbnails.
export { RoundCheckbox } from '../renderer/toolkit/RoundCheckbox';
// Why a tool can't run on this Mac, with the one thing to do about it; and
// the switch Settings uses for a choice that is on or off.
export { ReasonCard } from '../renderer/toolkit/ReasonCard';
export { Switch } from '../renderer/components/settingsParts';

// Results: the section every tool's and download's results show in, and
// their card. Tools using standardTool get these without asking.
export {
  ResultCard,
  clock,
  revealLabel,
  type Playable,
} from '../renderer/toolkit/ResultCard';
export { copyResult, trashResult } from '../renderer/toolkit/resultOut';
export { Results, type ResultItem } from '../renderer/toolkit/Results';

// The Desk: the frame of a PDF tool's page, which says where files of
// another kind could go and what could follow a run, as only the app,
// knowing every tool, can. Its parts are in ./pdfParts.
export { ToolDesk as Desk } from '../renderer/pdf/desk/ToolDesk';
export * from './pdfParts';
