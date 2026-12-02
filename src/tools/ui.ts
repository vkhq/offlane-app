// Everything a tool's manifest.ts and page.tsx use, in one place, so a tool
// folder imports from here and not from around the app. Renderer only: a
// handler.ts imports from ./backend instead.
export * from '../renderer/components/icons';
export { ToolLayout } from '../renderer/toolkit/ToolLayout';
// The canvas a tool page is drawn on: `reveal` glides something into view.
export { useCanvas } from '../renderer/toolkit/Canvas';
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
export { summarizeOptions } from '../shared/tools';
export { useSession } from '../renderer/sessions';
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
  type ToolEditorProps,
} from '../renderer/toolkit/standardTool';
export {
  AudioTrimEditor,
  GifClipEditor,
  TrimEditor,
} from '../renderer/toolkit/TrimEditor';
export { ResizeEditor } from '../renderer/toolkit/ResizeEditor';
export { RotateEditor } from '../renderer/toolkit/RotateEditor';
export { AspectEditor } from '../renderer/toolkit/AspectEditor';
export { CropEditor } from '../renderer/toolkit/CropEditor';
export { SpeedEditor } from '../renderer/toolkit/SpeedEditor';
export { AudioTrackPicker } from '../renderer/toolkit/AudioTrackPicker';
export { GifPreview } from '../renderer/toolkit/GifPreview';
export {
  defineTool,
  type Tool,
  type ToolPage,
  type ToolPageProps,
} from '../renderer/toolkit/types';
export { ProgressBar } from '../renderer/components/ProgressBar';
export { useTabState } from '../renderer/tabState';
export {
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

// The Desk: the frame of a PDF tool's page, its files and its panel's parts.
export { ToolDesk as Desk } from '../renderer/pdf/desk/ToolDesk';
export type {
  DeskHistory,
  DeskMore,
  DeskProps,
} from '../renderer/pdf/desk/Desk';
export { MainButton, PanelSection, SaveAs } from '../renderer/pdf/desk/Panel';
export {
  type DeskItem,
  type Documents,
  useDocuments,
} from '../renderer/pdf/desk/useDocuments';
// Its runs, the strip that says how they went, and its Board kept with the
// tab and History.
export {
  type DeskBoard,
  type DeskRun,
  type DeskRunRequest,
  allPages,
  useDeskBoard,
  useDeskRun,
} from '../renderer/pdf/desk/useDeskRun';
export { Strip } from '../renderer/pdf/desk/Strip';
// The card a password tool's screen is, its fields, and what is typed in
// them, kept only in memory and let go of after a while.
export {
  NewPasswordCard,
  PasswordCard,
  PasswordField,
  useSecretTexts,
} from '../renderer/pdf/desk/PasswordCard';

// The Board a Desk's tool shows its pages on, how big they are drawn, the
// page looked at closely, and Move To… for the panel.
export {
  BOARD_TINTS,
  Board,
  SizeSlider,
  useThumbHeight,
} from '../renderer/pdf/board/Board';
export { MoveTo } from '../renderer/pdf/board/MoveTo';
export { Closer } from '../renderer/pdf/desk/Closer';
