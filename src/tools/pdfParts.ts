// The parts a PDF tool's screen is made of, but the Desk the app gives it
// (see ui.ts, which has these too). A screen that imports only these, and
// is handed its Desk, can be shown on the bench as well as in the app: the
// app's Desk reaches the list of every tool, which only the app's own
// bundle can make.
export type {
  DeskHistory,
  DeskMore,
  DeskProps,
} from '../renderer/pdf/desk/Desk';
export { MainButton, PanelSection, SaveAs } from '../renderer/pdf/desk/Panel';
export {
  type DeskItem,
  type Documents,
  keyOf,
  useDocuments,
} from '../renderer/pdf/desk/useDocuments';
export { useGiven } from '../renderer/pdf/desk/useGiven';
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
// A card for each whole file, put in order by dragging or by the keys.
export { type CardNudge, FileCards } from '../renderer/pdf/desk/FileCards';
// The Board of pages, and the size its pages are drawn at.
export {
  BOARD_TINTS,
  Board,
  SizeSlider,
  useThumbHeight,
} from '../renderer/pdf/board/Board';
// Pages marked by clicking them or typing them as a range, as one choice.
export {
  type Marking,
  MarkedField,
  useMarking,
} from '../renderer/pdf/board/Marking';
// The frames and names of the parts a split PDF will be saved as.
export { Cuts, PART_TINTS } from '../renderer/pdf/board/Cuts';
// The page looked at closely, and Move To… for the panel.
export { MoveTo } from '../renderer/pdf/board/MoveTo';
export { Closer } from '../renderer/pdf/desk/Closer';
// The card a password tool's screen is, its fields, and what is typed in
// them, kept only in memory and let go of after a while.
export {
  NewPasswordCard,
  PasswordCard,
  PasswordField,
  useSecretTexts,
} from '../renderer/pdf/desk/PasswordCard';
// What every page has, as ui.ts gives it too, and how a page opens another
// tool in a new tab with files of its own.
export { useDraft } from '../renderer/drafts';
export { OpenSeededContext, useTabState } from '../renderer/tabState';
export type { Item } from '../renderer/toolkit/DropZone';
export type { Tool } from '../renderer/toolkit/types';
// The classes the toolkit's parts share, and a number of bytes as the app
// writes one: "3.4 MB".
export * as styles from '../renderer/toolkit/styles';
export { formatBytes } from '../renderer/downloads';
// A file's small picture, as History shows it, and how files given are
// added to a list, those of other kinds refused.
export { itemPreview } from '../renderer/sessions';
export { addItems } from '../renderer/toolkit/pageDrops';
// A page as it is and as it would be made, with a handle between them.
export { BeforeAfter } from '../renderer/toolkit/BeforeAfter';
// The icon and small button a card's parts use, and the icons of the
// buttons that turn, duplicate and remove pages.
export {
  Files,
  Info,
  RotateCcw,
  RotateCw,
  Tag,
  Trash,
} from '../renderer/components/icons';
export { smallButton } from '../renderer/toolkit/styles';
// A pop-up menu of choices, as the app's other menus are.
export { SelectMenu } from '../renderer/toolkit/SelectMenu';
// The Viewer, what is in the bar for it, and things placed on its pages.
export { Viewer } from '../renderer/pdf/viewer/Viewer';
export { ViewerBar } from '../renderer/pdf/viewer/Zoom';
export {
  type Viewer as ViewerState,
  usePages,
} from '../renderer/pdf/viewer/usePages';
export {
  type Placing,
  Things,
  usePlacing,
} from '../renderer/pdf/viewer/Things';
// Sign's panel: the signatures kept, and making a new one.
export {
  type Signatures,
  SignPanel,
  useSignatures,
} from '../renderer/pdf/sign/SignPanel';
// Text and dates typed on the pages, and the icons Sign offers them with.
export {
  TextSettings,
  measureText,
  textCarried,
  useTextThings,
} from '../renderer/pdf/sign/TextThing';
export {
  DateSettings,
  dateCarried,
  useMacLocale,
} from '../renderer/pdf/sign/DateThing';
export { Calendar, Type } from '../renderer/components/icons';
// A PDF's form, filled in on its pages, and its part of the panel.
export {
  type FormFilling,
  Fields,
  FormPanel,
  useFormFilling,
} from '../renderer/pdf/sign/Fields';
// A box's frame and grips, and a press that may become a drag: for a tool
// that draws one box of its own over the pages (Crop Pages).
export { Handles, snapNear, useDrag } from '../renderer/pdf/viewer/Handles';
// One page's picture, asked for at a width, for a tool that draws pages
// its own way.
export { usePagePicture } from '../renderer/pdf/usePagePicture';
