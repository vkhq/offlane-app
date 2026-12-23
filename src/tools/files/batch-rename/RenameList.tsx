import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  addAnswer,
  type KnownFiles,
  type ListedFile,
  nothingKnown,
  renameFiles,
} from 'offlane-core/shared/rename/info';
import {
  countsLine,
  dropPlace,
  heldReason,
  renameAction,
  rowWords,
  rowsInView,
  rowsToShow,
  scrollToRow,
} from '../../../shared/rename/list';
import { moveItem, orderFiles } from 'offlane-core/shared/rename/order';
import { shownFiles, waitingReason } from 'offlane-core/shared/rename/run';
import {
  noteWords,
  planRenames,
  problemWords,
  type RenameRow,
} from 'offlane-core/shared/rename/problems';
import { MAX_PAGE_FILES } from 'offlane-core/shared/pageInput';
import {
  ArrowRight,
  CanvasFoot,
  Check,
  ChevronDown,
  CircleAlert,
  File as FileIcon,
  Folder,
  type Item,
  Plus,
  SelectMenu,
  type ToolListProps,
  X,
  useCanvas,
} from '../../ui';
import {
  options,
  renameOrder,
  renameSettings,
  type RenameValues,
} from 'offlane-core/tools/files/batch-rename/options';

/** Each row's height, in pixels: the list draws only the rows in view, so
 *  it has to know where each one is without measuring. */
const ROW = 36;

/** Lasting ids for the files, so a row keeps its focus and what main said
 *  of it when the rows move. */
const ids = new WeakMap<object, string>();
const idOf = (item: Item) => {
  if (typeof item === 'string') return item;
  let id = ids.get(item);
  if (!id) {
    id = crypto.randomUUID();
    ids.set(item, id);
  }
  return id;
};

/** The choices of a select option, as SelectMenu takes them. */
const choicesOf = (key: 'mode' | 'order' | 'case' | 'format' | 'where') => {
  const setting = options[key];
  return setting.kind === 'select'
    ? setting.options.map((value): [string, string] => [value, value])
    : [];
};

// Focus is a solid ring in the accent, so it stands out at 3:1 on white.
const field =
  'h-7 min-w-0 rounded-md bg-field/70 px-2 text-[13px] text-ink outline-none select-text placeholder:text-ink-faint focus:ring-2 focus:ring-accent disabled:bg-transparent';
const menuButton =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-ink-soft';
const fieldLabel = 'flex items-center gap-1.5 text-[12px] text-ink-soft';

/** What main has said of the files so far, asked again whenever the files
 *  change and when the window comes back to the front, as they may have
 *  been changed in Finder meanwhile. Not while the list is a record. */
function useKnownFiles(
  items: readonly Item[],
  listed: ListedFile[],
  locked: boolean,
) {
  const [known, setKnown] = useState<KnownFiles>(nothingKnown);
  const [asked, setAsked] = useState(0);
  // The same files in another order are not worth asking about again.
  const set = listed
    .map((file) => file.id)
    .sort()
    .join('\u0000');
  const latest = useRef({ items, listed });
  latest.current = { items, listed };
  useEffect(() => {
    if (locked) return;
    const onFocus = () => setAsked((count) => count + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [locked]);
  useEffect(() => {
    if (locked) return;
    const { items: given, listed: files } = latest.current;
    const asking = files.slice(0, MAX_PAGE_FILES);
    const askFor = given
      .slice(0, MAX_PAGE_FILES)
      .filter((item) => typeof item !== 'string');
    if (askFor.length !== asking.length || asking.length === 0) return;
    let live = true;
    window.tools
      .renameInfo(askFor)
      .then((answer) => {
        if (!live) return;
        setKnown((current) =>
          addAnswer(
            current,
            asking.map((file) => file.id),
            answer,
          ),
        );
      })
      // Nothing more is known: the rows show as they are, and the run
      // checks every name again before it changes one.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [set, asked, locked]);
  return known;
}

/**
 * Batch Rename's list: how to rename (a mode with its fields, the order to
 * number in, and the case), every file's old name beside its new one with
 * any problem in words, and the count and the button. Only the rows in
 * view are drawn, so a thousand files type as fast as a dozen. In As Added,
 * rows are dragged into order, or moved with ⌥↑ and ⌥↓.
 */
export function RenameList({
  items,
  onItemsChange,
  values: given,
  onChange,
  locked,
  held,
  busy,
  onRun,
  onHeld,
  onShown,
  shortcut,
}: ToolListProps) {
  const values = given as RenameValues;
  const set = (key: keyof RenameValues, value: string | number | boolean) =>
    onChange({ [key]: value });

  const listed = useMemo(
    () =>
      items.flatMap((item): ListedFile[] =>
        typeof item === 'string' ? [] : [{ id: idOf(item), name: item.name }],
      ),
    [items],
  );
  const known = useKnownFiles(items, listed, locked);
  // Each file's stamp when main first answered for it, so a file changed
  // since shows as changed. Kept for the list's life.
  const seen = useRef(new Map<string, string>()).current;

  // Typing goes on at once; the thousand names catch up a moment later if
  // they must, never holding a key back.
  const deferred = useDeferredValue(values);
  const order = renameOrder(deferred);
  const rows = useMemo(() => {
    const files = renameFiles(listed, known, seen);
    return planRenames(
      orderFiles(files, order),
      renameSettings(deferred),
      known.folders,
    );
  }, [listed, known, seen, order, deferred]);

  // As a run starts, however it is started, what the list shows for each
  // file: worked out from the values as they are that moment, not as the
  // rows may still be catching up, since those are what main is sent and
  // works the names out from again.
  const latest = useRef({ values, listed, known });
  latest.current = { values, listed, known };
  useEffect(() => {
    onShown(() => {
      const { values: now, listed: files, known: told } = latest.current;
      const plan = planRenames(
        orderFiles(renameFiles(files, told, seen), renameOrder(now)),
        renameSettings(now),
        told.folders,
      );
      return {
        locale: Intl.DateTimeFormat().resolvedOptions().locale,
        files: shownFiles(
          files.map((file) => file.id),
          plan,
          seen,
        ),
      };
    });
    return () => onShown(null);
  }, [onShown, seen]);

  const tooMany =
    items.length > MAX_PAGE_FILES
      ? `Batch Rename takes up to ${MAX_PAGE_FILES.toLocaleString()} files at once. Remove ${(items.length - MAX_PAGE_FILES).toLocaleString()} to go on.`
      : null;
  // Until main has said where each file is, no name can be checked.
  const waiting = waitingReason(
    listed.map((file) => file.id),
    known.files,
  );
  const ownHold = tooMany ?? waiting ?? heldReason(rows);
  useEffect(() => {
    onHeld(locked ? null : ownHold);
  }, [ownHold, locked, onHeld]);
  useEffect(() => () => onHeld(null), [onHeld]);

  const draggable = !locked && order === 'added' && rows.length > 1;
  const remove = (id: string) =>
    onItemsChange(items.filter((item) => idOf(item) !== id));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    onItemsChange(moveItem(items, from, to));
  };

  return (
    <div className="flex flex-col rounded-2xl bg-canvas shadow-card">
      <Controls values={values} set={set} locked={locked} />
      <Rows
        rows={rows}
        locked={locked}
        draggable={draggable}
        onMove={move}
        onRemove={remove}
      />
      <CanvasFoot>
        <Foot
          line={countsLine(rows)}
          note={locked ? null : (held ?? ownHold)}
          action={renameAction(rows)}
          canRun={!locked && !busy && !held && !ownHold}
          locked={locked}
          shortcut={shortcut}
          onRun={onRun}
          onAdd={(files) => onItemsChange([...items, ...files])}
        />
      </CanvasFoot>
    </div>
  );
}

/** The mode as a segmented control, the order and case on the right, and
 *  the chosen mode's fields under them. */
function Controls({
  values,
  set,
  locked,
}: {
  values: RenameValues;
  set: (key: keyof RenameValues, value: string | number | boolean) => void;
  locked: boolean;
}) {
  const modes = choicesOf('mode').map(([mode]) => mode);
  const pick = (
    key: 'order' | 'case' | 'format' | 'where' | 'addWhere',
    label: string,
    shown?: string,
  ) => (
    <SelectMenu
      label={label}
      // Said with what it is set to, as a screen reader hears the button by
      // this name alone.
      hint={`${label}: ${values[key]}`}
      value={values[key]}
      choices={choicesOf(key === 'addWhere' ? 'where' : key)}
      readOnly={locked}
      onChange={(value) => set(key, value)}
      className={menuButton}
    >
      {shown && <span className="text-ink-soft">{shown}</span>}
      <span className="text-ink">{values[key]}</span>
      <ChevronDown size={12} />
    </SelectMenu>
  );
  const text = (
    key: 'find' | 'replaceWith' | 'addText' | 'name',
    label: string,
    width: string,
  ) => (
    <label className={fieldLabel}>
      {label}
      <input
        type="text"
        spellCheck={false}
        maxLength={255}
        disabled={locked}
        value={values[key]}
        placeholder={options[key].placeholder}
        onChange={(event) => set(key, event.target.value)}
        className={`${field} ${width}`}
      />
    </label>
  );
  const tick = (key: 'matchCase' | 'includeExtension', label: string) => (
    <label className={`${fieldLabel} select-none`}>
      <input
        type="checkbox"
        disabled={locked}
        checked={values[key]}
        onChange={(event) => set(key, event.target.checked)}
        className="size-3.5 accent-ink"
      />
      {label}
    </label>
  );

  let fields: ReactNode;
  if (values.mode === 'Add Text') {
    fields = (
      <>
        {text('addText', 'Add', 'w-52')}
        {pick('addWhere', 'Where')}
      </>
    );
  } else if (values.mode === 'Format') {
    fields = (
      <>
        {pick('format', 'Format')}
        {text('name', 'Custom Format', 'w-32')}
        {pick('where', 'Where')}
        <label className={fieldLabel}>
          Start Numbers At
          <input
            type="number"
            min={0}
            step={1}
            disabled={locked}
            value={values.startAt}
            onChange={(event) => {
              const typed = event.target.valueAsNumber;
              if (Number.isFinite(typed)) set('startAt', typed);
            }}
            className={`${field} w-18`}
          />
        </label>
      </>
    );
  } else {
    fields = (
      <>
        {text('find', 'Find', 'w-40')}
        {text('replaceWith', 'Replace With', 'w-40')}
        {tick('matchCase', 'Match Case')}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 border-b border-hairline px-4 pt-3.5 pb-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <Segmented
          label="How to Rename"
          choices={modes}
          value={values.mode}
          disabled={locked}
          onChange={(mode) => set('mode', mode)}
        />
        <div className="ml-auto flex items-center gap-1">
          {pick('order', 'Sort', 'Sort:')}
          {pick('case', 'Case', 'Case:')}
        </div>
      </div>
      <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-2">
        {fields}
        <span className="ml-auto">
          {tick('includeExtension', 'Include Extension')}
        </span>
      </div>
    </div>
  );
}

/** One choice of several, as macOS's segmented control: ← and → move
 *  between them, as between radio buttons. */
function Segmented({
  label,
  choices,
  value,
  disabled,
  onChange,
}: {
  label: string;
  choices: string[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const at = Math.max(0, choices.indexOf(value));
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => {
        const step =
          event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step || disabled) return;
        event.preventDefault();
        const next = (at + step + choices.length) % choices.length;
        onChange(choices[next]);
        const buttons =
          event.currentTarget.querySelectorAll<HTMLButtonElement>('button');
        buttons[next]?.focus();
      }}
      // The lighter grey, on which the choices not taken still read at 4.5:1.
      className="inline-flex rounded-lg bg-well p-0.5"
    >
      {choices.map((choice, index) => (
        <button
          key={choice}
          type="button"
          role="radio"
          aria-checked={index === at}
          tabIndex={index === at ? 0 : -1}
          disabled={disabled && index !== at}
          onClick={() => onChange(choice)}
          className={`h-6 rounded-md px-3 text-[12px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            index === at ? 'bg-raised text-ink shadow-float' : 'text-ink-soft'
          }`}
        >
          {choice}
        </button>
      ))}
    </div>
  );
}

/** How many rows to show before scrolling, as the window is sized now. */
function useRowsShown() {
  const [count, setCount] = useState(() => rowsToShow(window.innerHeight, ROW));
  useEffect(() => {
    const onResize = () => setCount(rowsToShow(window.innerHeight, ROW));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return count;
}

/** A row being dragged into place: where it was, and where it would go. */
type Dragging = { from: number; to: number; startY: number; moved: boolean };

/**
 * The rows, old name beside new, drawn only where in view. ↑ and ↓ move
 * between them (one row takes the Tab stop); in As Added, ⌥↑ and ⌥↓ move
 * the row, and a row can be dragged, the list scrolling at its edges.
 * Delete takes a file out of the list.
 */
function Rows({
  rows,
  locked,
  draggable,
  onMove,
  onRemove,
}: {
  rows: RenameRow[];
  locked: boolean;
  draggable: boolean;
  onMove: (from: number, to: number) => void;
  onRemove: (id: string) => void;
}) {
  const canvas = useCanvas();
  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const shownRows = useRowsShown();
  const height = Math.min(rows.length, shownRows) * ROW;
  const { first, last } = rowsInView(scrollTop, height, ROW, rows.length);
  /** The row with the Tab stop, by file id, so it follows the file. */
  const [current, setCurrent] = useState<string | null>(null);
  const focusAfter = useRef<string | null>(null);
  const [drag, setDrag] = useState<Dragging | null>(null);
  const scrolling = useRef<number | null>(null);

  const currentAt = Math.max(
    0,
    rows.findIndex((row) => row.file.id === current),
  );

  // A row moved or reached with the keys keeps the focus once it is drawn.
  useLayoutEffect(() => {
    const id = focusAfter.current;
    if (!id || !box.current) return;
    const row = box.current.querySelector<HTMLElement>(
      `[data-row="${CSS.escape(id)}"]`,
    );
    if (row) {
      focusAfter.current = null;
      row.focus({ preventScroll: true });
      // One moved with the keys had the focus already, so the canvas isn't
      // told of it, and it may have gone behind the foot.
      if (row.matches(':focus-visible')) canvas?.reveal(row);
    }
  });

  const reveal = (index: number) => {
    const list = box.current;
    if (!list) return;
    const to = scrollToRow(index, list.scrollTop, height, ROW);
    if (to !== null) {
      list.scrollTop = to;
      setScrollTop(to);
    }
  };
  const goTo = (index: number) => {
    const row = rows[index];
    if (!row) return;
    setCurrent(row.file.id);
    focusAfter.current = row.file.id;
    reveal(index);
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const id = rows[index].file.id;
    const step =
      event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (step && event.altKey) {
      if (!draggable || event.metaKey) return;
      event.preventDefault();
      const to = index + step;
      if (to < 0 || to >= rows.length) return;
      onMove(index, to);
      setCurrent(id);
      focusAfter.current = id;
      reveal(to);
    } else if (step && !event.metaKey) {
      event.preventDefault();
      goTo(Math.min(rows.length - 1, Math.max(0, index + step)));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      goTo(event.key === 'Home' ? 0 : rows.length - 1);
    } else if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      !locked
    ) {
      event.preventDefault();
      const next = rows[index + 1] ?? rows[index - 1];
      if (next) {
        setCurrent(next.file.id);
        focusAfter.current = next.file.id;
      }
      onRemove(id);
    }
  };

  // While dragging near an edge, the list scrolls on its own.
  const stopScrolling = () => {
    if (scrolling.current !== null) cancelAnimationFrame(scrolling.current);
    scrolling.current = null;
  };
  useEffect(() => stopScrolling, []);

  // A file taken out, or added, while a row is held: what it was dragged
  // from is no longer where it was, so the drag is let go of.
  useEffect(() => {
    setDrag(null);
    stopScrolling();
  }, [rows.length]);
  const placeAt = (clientY: number) => {
    const list = box.current;
    if (!list) return 0;
    const { top } = list.getBoundingClientRect();
    return dropPlace(clientY - top + list.scrollTop, ROW, rows.length);
  };
  const edgeScroll = (clientY: number) => {
    stopScrolling();
    const list = box.current;
    if (!list) return;
    const { top, bottom } = list.getBoundingClientRect();
    const speed =
      clientY < top + ROW
        ? -Math.ceil((top + ROW - clientY) / 4)
        : clientY > bottom - ROW
          ? Math.ceil((clientY - bottom + ROW) / 4)
          : 0;
    if (!speed) return;
    const step = () => {
      list.scrollTop += speed;
      setScrollTop(list.scrollTop);
      setDrag((current) =>
        current ? { ...current, to: placeAt(clientY) } : current,
      );
      scrolling.current = requestAnimationFrame(step);
    };
    scrolling.current = requestAnimationFrame(step);
  };

  const onPointerDown = (event: PointerEvent, index: number) => {
    if (!draggable || event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ from: index, to: index, startY: event.clientY, moved: false });
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag) return;
    // A small slip of a click isn't a drag.
    if (!drag.moved && Math.abs(event.clientY - drag.startY) < 4) return;
    setDrag({ ...drag, moved: true, to: placeAt(event.clientY) });
    edgeScroll(event.clientY);
  };
  const onPointerUp = (event: PointerEvent) => {
    stopScrolling();
    if (!drag) return;
    setDrag(null);
    // Sorted another way, or run, while it was held: it can't move now.
    if (!drag.moved || !draggable) return;
    const to = placeAt(event.clientY);
    const id = rows[drag.from]?.file.id;
    onMove(drag.from, to);
    if (id) {
      setCurrent(id);
      focusAfter.current = id;
    }
  };
  const onPointerCancel = () => {
    stopScrolling();
    setDrag(null);
  };

  // The row being dragged stays drawn while the list scrolls away from it,
  // or it would let go of the pointer.
  const drawn = [];
  for (let index = first; index < last; index++) drawn.push(index);
  if (drag && rows[drag.from] && (drag.from < first || drag.from >= last))
    drawn.push(drag.from);

  const shown: ReactNode[] = [];
  for (const index of drawn) {
    const row = rows[index];
    const id = row.file.id;
    const dragged = drag?.moved && drag.from === index;
    shown.push(
      <li
        key={id}
        data-row={id}
        tabIndex={index === currentAt ? 0 : -1}
        aria-setsize={rows.length}
        aria-posinset={index + 1}
        aria-label={rowWords(row)}
        title={draggable ? 'Drag to reorder, or press ⌥↑ or ⌥↓' : undefined}
        onFocus={() => setCurrent(id)}
        onKeyDown={(event) => onKeyDown(event, index)}
        onPointerDown={(event) => onPointerDown(event, index)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        // Its place is known only once the list is scrolled.
        style={{ top: index * ROW }}
        // The keys that act on a row, for a screen reader to say.
        aria-keyshortcuts={
          locked
            ? undefined
            : draggable
              ? 'Alt+ArrowUp Alt+ArrowDown Delete'
              : 'Delete'
        }
        // The row with the focus is ringed inside its edges, which the list
        // would otherwise cut off.
        className={`group absolute inset-x-0 grid h-9 grid-cols-[16px_minmax(0,1fr)_14px_minmax(0,1fr)_minmax(0,13rem)_24px] items-center gap-2.5 rounded-md px-4 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid ${
          draggable ? 'cursor-grab active:cursor-grabbing' : ''
        } ${dragged ? 'opacity-40' : ''}`}
      >
        <RowLine row={row} />
        {locked ? (
          <span />
        ) : (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Remove ${row.file.name}`}
            title="Remove from the list"
            onClick={() => onRemove(id)}
            className="grid size-6 place-items-center rounded-md text-ink-soft opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 hover:bg-ink/5 hover:text-ink"
          >
            <X size={13} />
          </button>
        )}
      </li>,
    );
  }

  return (
    <div
      ref={box}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      // Its height is the rows', up to a dozen: known only from their count.
      style={{ height }}
      className="overflow-y-auto overscroll-contain"
    >
      <ul
        aria-label="Files to rename"
        // As tall as every row, so it scrolls as if each were drawn.
        style={{ height: rows.length * ROW }}
        className="relative"
      >
        {shown}
        {drag?.moved && (
          <div
            aria-hidden
            // Where the row would go, as it is dragged.
            style={{
              top: drag.to * ROW + (drag.to > drag.from ? ROW - 1 : -1),
            }}
            className="pointer-events-none absolute inset-x-4 h-0.5 rounded-full bg-accent"
          />
        )}
      </ul>
    </div>
  );
}

/** A row's words: its icon, old name, an arrow, the new name, and how it
 *  stands. */
function RowLine({ row }: { row: RenameRow }) {
  const Icon = row.file.isFolder ? Folder : FileIcon;
  const name = row.file.name;
  return (
    <>
      <Icon size={14} className="text-ink-faint" />
      <span className="truncate text-ink-soft" title={name}>
        {name}
      </span>
      <ArrowRight size={12} className="text-ink-faint" />
      <span
        className={`truncate ${
          row.status === 'change'
            ? 'font-medium text-ink'
            : row.status === 'problem'
              ? 'text-ink-soft line-through decoration-ink-faint'
              : 'text-ink-soft'
        }`}
        title={row.newName}
      >
        {row.newName}
      </span>
      {row.status === 'problem' && row.problem ? (
        <span className="flex min-w-0 items-center gap-1 justify-self-end text-[12px] font-medium text-danger-strong">
          <CircleAlert size={13} className="shrink-0" />
          <span className="truncate" title={problemWords(row.problem)}>
            {problemWords(row.problem)}
          </span>
        </span>
      ) : row.status === 'unchanged' ? (
        <span className="justify-self-end text-[12px] text-ink-soft">
          Unchanged
        </span>
      ) : row.note ? (
        <span
          className="min-w-0 truncate justify-self-end text-[12px] text-ink-soft"
          title={noteWords(row.note)}
        >
          {noteWords(row.note)}
        </span>
      ) : (
        <Check size={13} className="justify-self-end text-ink-faint" />
      )}
    </>
  );
}

/** The count, why the button is held if it is, Add Files, and the
 *  button. */
function Foot({
  line,
  note,
  action,
  canRun,
  locked,
  shortcut,
  onRun,
  onAdd,
}: {
  line: string;
  note: string | null;
  action: string;
  canRun: boolean;
  locked: boolean;
  shortcut: string;
  onRun: () => void;
  onAdd: (files: File[]) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const noteId = useId();
  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-hairline px-4 py-2.5">
      {/* Read out as it changes, so the count and any reason the button
          is held are heard while typing in the fields above. */}
      <div role="status" className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] font-medium text-ink">{line}</span>
        {note && (
          <span
            id={noteId}
            className="truncate text-[12px] text-ink-soft"
            title={note}
          >
            {note}
          </span>
        )}
      </div>
      {!locked && (
        <>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = '';
              if (files.length > 0) onAdd(files);
            }}
          />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            className={menuButton}
          >
            <Plus size={13} />
            Add Files…
          </button>
          {/* Said to be off, never made so: a disabled button can't be
              reached by Tab, so a screen reader would never read why. */}
          <button
            type="button"
            data-run-button
            aria-disabled={!canRun}
            aria-describedby={note ? noteId : undefined}
            onClick={() => {
              if (canRun) onRun();
            }}
            aria-keyshortcuts="Meta+Enter"
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-canvas aria-disabled:opacity-40"
          >
            {action}
            <kbd aria-hidden className="font-sans font-medium opacity-50">
              {shortcut}
            </kbd>
            <ArrowRight size={14} />
          </button>
        </>
      )}
    </div>
  );
}
