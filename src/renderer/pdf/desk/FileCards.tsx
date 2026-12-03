// The files of a Desk that works on whole files (Merge), one card each, in
// the order they go: the first page, the name, how many pages and how big,
// and what the tool adds under them (a range of pages). A locked file is
// unlocked on its card; a file that couldn't be opened says why on its own
// card, and the others carry on.
//
// Cards are put in order by dragging one to a gap between others, or by
// ⌥ and the arrow keys on the card with the focus (⌥⌘ to either end). A
// drag begins after the pointer moves a little, shows a line where the
// card will go, and is put back by Esc or by leaving the window. A screen
// reader hears where a card went.

import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { type Box, type Gap, gapAt } from 'offlane-core/shared/pdf/board';
import {
  type DeskDoc,
  type ReadyDoc,
  WRONG_PASSWORD,
  counted,
  failedWords,
} from 'offlane-core/shared/pdf/desk';
import { dragBegins } from '../../../shared/pdf/drag';
import { edgeSpeed } from '../../../shared/pdf/grid';
import { CircleAlert, Lock, Plus, X } from '../../components/icons';
import { formatBytes } from '../../downloads';
import { iconButton, smallButton } from '../../toolkit/styles';
import { PageThumb } from '../PageThumb';
import { useDesk } from './context';

/** Where a card goes by the keys: a place back or on, or to either end. */
export type CardNudge = 'back' | 'on' | 'start' | 'end';

/** How tall a card's first page is drawn. */
const THUMB_HEIGHT = 132;

/** What is pressed inside a card that is its own, not the start of a
 *  drag: fields, buttons, links. */
const OWN_CONTROLS = 'input, textarea, select, button, a, label';

export interface FileCardsProps {
  /** What the list is called, for screen readers. */
  label: string;
  /** Moves the file `key` to before `before` (null: to the end). */
  onMove: (key: string, before: string | null) => void;
  /** Moves the file `key` by the keys. */
  onNudge: (key: string, nudge: CardNudge) => void;
  /** What an open file's card shows under its facts, given its place. */
  extra?: (doc: ReadyDoc, place: number) => ReactNode;
}

/** A card being carried: which, and the gap it would be dropped in. */
interface Carry {
  key: string;
  pointer: number;
  at: { x: number; y: number };
  gap: Gap | null;
  frame: number;
}

export function FileCards({ label, onMove, onNudge, extra }: FileCardsProps) {
  const { documents, choose } = useDesk();
  const { docs } = documents;
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const press = useRef<{ key: string; pointer: number; x: number; y: number }>(
    null,
  );
  const carry = useRef<Carry | null>(null);
  const [carried, setCarried] = useState<string | null>(null);
  const [line, setLine] = useState<{ x: number; y: number; h: number } | null>(
    null,
  );
  const [heard, setHeard] = useState('');
  // A card moved, to say where it went once the files are in their new
  // order.
  const moved = useRef<string | null>(null);
  const latest = useRef({ docs, onMove });
  latest.current = { docs, onMove };

  useEffect(() => {
    const key = moved.current;
    if (!key) return;
    moved.current = null;
    const place = docs.findIndex((doc) => doc.key === key);
    if (place < 0) return;
    setHeard(
      `Moved ${docs[place].name} to place ${place + 1} of ${docs.length}.`,
    );
  }, [docs]);

  /** The cards' boxes, in the window's pixels, in order. */
  const boxes = (): Box[] =>
    [...(list.current?.querySelectorAll<HTMLElement>('[data-card]') ?? [])].map(
      (element) => {
        const rect = element.getBoundingClientRect();
        return {
          key: element.dataset.card ?? '',
          x: rect.left,
          y: rect.top,
          w: rect.width,
          h: rect.height,
        };
      },
    );

  /** Shows the gap nearest the pointer, in the scroller's own pixels. */
  const follow = (now: Carry) => {
    const element = scroller.current;
    now.gap = gapAt(now.at, boxes());
    if (!element || !now.gap) {
      setLine(null);
      return;
    }
    const edge = element.getBoundingClientRect();
    setLine({
      x: now.gap.x - edge.left + element.scrollLeft,
      y: now.gap.y - edge.top + element.scrollTop,
      h: now.gap.h,
    });
  };

  // Each frame while carrying, the list scrolls if the pointer is near its
  // top or bottom, and the line follows the cards under it.
  const tick = () => {
    const now = carry.current;
    const element = scroller.current;
    if (!now || !element) return;
    const edge = element.getBoundingClientRect();
    const speed = edgeSpeed(now.at.y, edge.top, edge.bottom);
    if (speed !== 0) {
      const before = element.scrollTop;
      element.scrollTop += speed;
      if (element.scrollTop !== before) follow(now);
    }
    now.frame = requestAnimationFrame(tick);
  };

  /** Ends a drag, putting the card down where it is shown to go when
   *  `drop`, else back where it was. */
  const stop = (drop: boolean) => {
    const now = carry.current;
    press.current = null;
    if (!now) return;
    carry.current = null;
    cancelAnimationFrame(now.frame);
    if (scroller.current?.hasPointerCapture(now.pointer))
      scroller.current.releasePointerCapture(now.pointer);
    setCarried(null);
    setLine(null);
    if (!drop || !now.gap) return;
    const order = latest.current.docs.map((doc) => doc.key);
    const before = now.gap.before;
    // Dropped where it already is: in front of itself, or of the next.
    const at = order.indexOf(now.key);
    if (before === now.key || before === (order[at + 1] ?? null)) return;
    moved.current = now.key;
    latest.current.onMove(now.key, before);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || carry.current) return;
    const target = event.target as HTMLElement;
    if (target.closest(OWN_CONTROLS)) return;
    const card = target.closest<HTMLElement>('[data-card]');
    const key = card?.dataset.card;
    if (!key || latest.current.docs.length < 2) return;
    press.current = {
      key,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const now = carry.current;
    if (now) {
      if (event.pointerId !== now.pointer) return;
      now.at = { x: event.clientX, y: event.clientY };
      follow(now);
      return;
    }
    const from = press.current;
    if (!from || event.pointerId !== from.pointer) return;
    if (!dragBegins(from, { x: event.clientX, y: event.clientY })) return;
    const element = scroller.current;
    if (!element) return;
    element.setPointerCapture(event.pointerId);
    const begun: Carry = {
      key: from.key,
      pointer: event.pointerId,
      at: { x: event.clientX, y: event.clientY },
      gap: null,
      frame: 0,
    };
    carry.current = begun;
    setCarried(from.key);
    follow(begun);
    begun.frame = requestAnimationFrame(tick);
  };

  // While carrying, Esc puts the card back, and leaving the window does too.
  const active = carried !== null;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      stop(false);
    };
    const onBlur = () => stop(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
    };
    // `stop` reads only refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // The cards going ends a drag; nothing is left carried.
  useEffect(
    () => () => {
      const now = carry.current;
      if (now) cancelAnimationFrame(now.frame);
      carry.current = null;
    },
    [],
  );

  const onCardKey = (event: ReactKeyboardEvent<HTMLElement>, key: string) => {
    // Keys typed in a card's field are the field's.
    if (event.target !== event.currentTarget || !event.altKey) return;
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    const on = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    if (!back && !on) return;
    event.preventDefault();
    if (event.repeat && event.metaKey) return;
    const nudge: CardNudge = event.metaKey
      ? back
        ? 'start'
        : 'end'
      : back
        ? 'back'
        : 'on';
    moved.current = key;
    onNudge(key, nudge);
  };

  return (
    <div
      ref={scroller}
      className="relative h-full overflow-y-auto"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => stop(true)}
      onPointerCancel={() => stop(false)}
      onLostPointerCapture={() => stop(false)}
    >
      <ol
        ref={list}
        aria-label={label}
        className="flex flex-wrap content-start gap-4 p-6"
      >
        {docs.map((doc, place) => (
          <li
            key={doc.key}
            data-card={doc.key}
            tabIndex={0}
            aria-label={`${doc.name}, ${place + 1} of ${docs.length}`}
            onKeyDown={(event) => onCardKey(event, doc.key)}
            className={`relative flex w-52 shrink-0 flex-col gap-1 rounded-xl bg-canvas p-3 shadow-float outline-none select-none focus-visible:ring-3 focus-visible:ring-accent ${
              carried === doc.key ? 'opacity-40' : ''
            } ${docs.length > 1 ? 'cursor-grab' : ''}`}
          >
            <span
              aria-hidden
              className="absolute top-2 left-2 z-10 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[11px] font-semibold text-canvas tabular-nums"
            >
              {place + 1}
            </span>
            <button
              type="button"
              title={`Remove ${doc.name}`}
              aria-label={`Remove ${doc.name}`}
              onClick={() => documents.close(doc.key)}
              className={`${iconButton} absolute top-1.5 right-1.5 z-10`}
            >
              <X size={13} />
            </button>
            <Card
              doc={doc}
              first={doc === docs.find((each) => each.state === 'locked')}
              onRetry={() => documents.retry(doc.key)}
              onChoose={() => choose(doc.key)}
              extra={doc.state === 'ready' ? extra?.(doc, place) : undefined}
            />
          </li>
        ))}
        <li className="flex w-52 shrink-0">
          <button
            type="button"
            onClick={() => choose(null)}
            className="flex min-h-32 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line text-[13px] font-medium text-ink-soft hover:bg-ink/5 hover:text-ink"
          >
            <Plus size={18} />
            Add PDFs
          </button>
        </li>
      </ol>
      {line && (
        <div
          aria-hidden
          className="pointer-events-none absolute w-0.5 -translate-x-1/2 rounded-full bg-brand"
          style={{ left: line.x, top: line.y, height: line.h }}
        />
      )}
      <div role="status" aria-live="polite" className="sr-only">
        {heard}
      </div>
    </div>
  );
}

/** What a card shows of its file, as it stands. */
function Card({
  doc,
  first,
  onRetry,
  onChoose,
  extra,
}: {
  doc: DeskDoc;
  /** The first locked file takes the keys at once. */
  first: boolean;
  onRetry: () => void;
  onChoose: () => void;
  extra?: ReactNode;
}) {
  const name = (
    <p className="truncate text-[13px] font-semibold" title={doc.name}>
      {doc.name}
    </p>
  );
  switch (doc.state) {
    case 'opening':
      return (
        <>
          <Picture>
            <div className="aspect-[210/297] h-[132px] rounded-[3px] bg-group shadow-float motion-safe:animate-pulse" />
          </Picture>
          {name}
          <p className="text-[12px] text-ink-soft">Opening…</p>
        </>
      );
    case 'ready': {
      const { info } = doc;
      const page = info.pages[0];
      return (
        <>
          <Picture>
            {page && (
              <PageThumb
                doc={info.id}
                page={0}
                version={info.version}
                size={[page.width, page.height]}
                turn={0}
                height={THUMB_HEIGHT}
                label=""
              />
            )}
          </Picture>
          {name}
          <p className="text-[12px] text-ink-soft">
            {counted(info.pages.length, 'page')} · {formatBytes(info.bytes)}
          </p>
          {extra}
        </>
      );
    }
    case 'locked':
      return <LockedFile doc={doc} first={first} name={name} />;
    case 'failed':
      return (
        <>
          <Picture>
            <CircleAlert size={22} className="text-ink-faint" />
          </Picture>
          <p className="text-[12px] text-ink">
            {failedWords(doc.name, doc.reason)}
          </p>
          <div className="flex flex-wrap gap-1 pt-1">
            {doc.reason === 'busy' && (
              <button type="button" onClick={onRetry} className={smallButton}>
                Try Again
              </button>
            )}
            <button
              type="button"
              onClick={onChoose}
              className="h-6.5 cursor-pointer rounded-md bg-ink px-2.5 text-[12px] font-semibold text-canvas hover:opacity-90"
            >
              Choose Another
            </button>
          </div>
        </>
      );
  }
}

/** The place a card's first page takes, the same on every card. */
function Picture({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-40 shrink-0 items-center justify-center">
      {children}
    </div>
  );
}

/**
 * A locked file's card: a password field and Unlock. A wrong password says
 * so and leaves what was typed chosen, so typing again replaces it. The
 * password is held only in this field until it is sent to main, and is let
 * go of once the file opens.
 */
function LockedFile({
  doc,
  first,
  name,
}: {
  doc: Extract<DeskDoc, { state: 'locked' }>;
  first: boolean;
  name: ReactNode;
}) {
  const { documents } = useDesk();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [said, setSaid] = useState('');
  const live = useRef(true);
  const sending = useRef(false);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  useEffect(() => {
    if (first) field.current?.focus();
  }, [first]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // A second ↵ before the first is answered isn't a second try.
    if (doc.trying || sending.current || password === '') return;
    sending.current = true;
    const result = await documents.unlock(doc.key, password).finally(() => {
      sending.current = false;
    });
    if (!live.current) return;
    if (result.state === 'wrong') {
      setSaid(WRONG_PASSWORD);
      field.current?.focus();
      field.current?.select();
    } else if (result.state === 'refused') {
      setSaid(result.words);
      field.current?.focus();
    } else {
      setPassword('');
      setSaid('');
    }
  };

  return (
    <form
      onSubmit={(event) =>
        submit(event).catch((error: unknown) =>
          console.warn('The password could not be tried:', error),
        )
      }
      aria-label={`${doc.name} is locked`}
      className="flex flex-col gap-1"
    >
      <Picture>
        <span className="grid size-10 place-items-center rounded-full bg-group text-ink-soft">
          <Lock size={18} />
        </span>
      </Picture>
      {name}
      <label htmlFor={id} className="text-[12px] text-ink-soft">
        Needs a password to open.
      </label>
      <input
        ref={field}
        id={id}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={password}
        aria-invalid={said === WRONG_PASSWORD}
        aria-describedby={said ? `${id}-said` : undefined}
        onChange={(event) => {
          setPassword(event.target.value);
          if (said) setSaid('');
        }}
        className="h-7.5 w-full rounded-lg bg-group px-2.5 text-[13px] outline-none select-text focus:ring-3 focus:ring-accent"
      />
      <div className="flex items-start justify-between gap-2 pt-1">
        <p
          id={`${id}-said`}
          role="alert"
          className="min-h-4 min-w-0 text-[12px] text-red-600"
        >
          {said}
        </p>
        <button
          type="submit"
          disabled={doc.trying || password === ''}
          className="h-7 shrink-0 cursor-pointer rounded-lg bg-ink px-3 text-[12px] font-semibold text-canvas hover:opacity-90 disabled:cursor-default disabled:bg-field disabled:text-ink-faint disabled:hover:opacity-100"
        >
          {doc.trying ? 'Unlocking…' : 'Unlock'}
        </button>
      </div>
    </form>
  );
}
