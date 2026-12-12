// The links on the Viewer's pages. Each lies clear over where it is printed,
// a button a click or the keys can press, which shows faintly as the
// pointer is over it.
//
// A link to a page of the same PDF goes there, to the spot it names, and
// Back comes back to where the view was. (⌘[ stays the app's own Back,
// between its pages.) A link to the web or an
// email address first asks, showing the address in full, and opens only
// when the person says so. The page never opens it itself: it names the
// link by its place on its page, and main reads the address from the PDF
// again and opens it in the person's browser or mail app. Links of any
// other kind are never told to the page at all.
//
// Links are asked of main a moment after a page is drawn, as its words
// are, and the last pages' are kept.

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { boxOnView, linkScroll } from '../../../shared/pdf/find';
import {
  type PageLink,
  addressShown,
  linkHeard,
} from 'offlane-core/shared/pdf/links';
import { placesOf } from '../../../shared/pdf/outlineView';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';
import {
  type ViewBox,
  type ViewPlace,
  placeAt,
  scrollTo,
} from 'offlane-core/shared/pdf/view';
import { ChevronLeft, Globe } from '../../components/icons';
import type { Viewer } from './usePages';

/** How long a page is drawn before its links are asked for. */
const ASK_AFTER = 120;

/** How many places Back remembers. */
const BACK_STEPS = 50;

/** How long a note that a link couldn't be followed stays. */
const NOTE_FOR = 4000;

/** A web link waiting for the person to say it may be opened. */
interface Asking {
  doc: PdfId;
  page: number;
  index: number;
  address: string;
}

export interface Links {
  /** The places Back goes to, the latest last. */
  back: ViewPlace[];
  goBack: () => void;
  asking: Asking | null;
  /** Opens the web link asked about, or doesn't. */
  answer: (open: boolean) => void;
  note: string | null;
  /** Follows a link on the page at `place` in the Viewer. */
  follow: (place: number, link: PageLink, index: number) => void;
}

export function useLinks({
  viewer,
  pages,
  docs,
}: {
  viewer: Viewer;
  pages: readonly BoardPage[];
  docs: ReadonlyMap<PdfId, PdfInfo>;
}): Links {
  const [back, setBack] = useState<ViewPlace[]>([]);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const places = useMemo(() => placesOf(pages), [pages]);

  // Kept beside the state too, so a quick second press acts on what the
  // first left.
  const backs = useRef<ViewPlace[]>([]);
  const keepBack = useCallback((next: ViewPlace[]) => {
    backs.current = next;
    setBack(next);
  }, []);

  // The link asked about, also kept beside the state, so a second click on
  // Open Link before the dialog goes doesn't open it again.
  const asked = useRef<Asking | null>(null);
  const ask = useCallback((next: Asking | null) => {
    asked.current = next;
    setAsking(next);
  }, []);

  // Places kept for Back are places among these pages: other pages, or
  // pages in another order, start again with none.
  useEffect(() => {
    backs.current = [];
    asked.current = null;
    setBack([]);
    setAsking(null);
  }, [pages]);

  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(noteTimer.current), []);
  const say = useCallback((words: string) => {
    setNote(words);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), NOTE_FOR);
  }, []);

  const latest = useRef({ viewer, pages, places, docs });
  useLayoutEffect(() => {
    latest.current = { viewer, pages, places, docs };
  });

  const follow = useCallback(
    (place: number, link: PageLink, index: number) => {
      const { viewer: now, pages: shown, places: where } = latest.current;
      const from = shown[place];
      if (!from || from.doc === null) return;
      if (link.kind === 'web') {
        ask({
          doc: from.doc,
          page: from.page,
          index,
          address: link.address,
        });
        return;
      }
      const to = where.get(`${from.doc}:${link.page}`);
      const element = now.element;
      if (to === undefined) {
        say('That page isn’t shown here.');
        return;
      }
      if (!element) return;
      const here = placeAt(now.layout, {
        top: element.scrollTop,
        left: element.scrollLeft,
      });
      keepBack([...backs.current, here].slice(-BACK_STEPS));
      if (link.at === null) {
        now.go(to);
        return;
      }
      const target = shown[to];
      const height = target?.size[1] ?? 0;
      const scroll = linkScroll(
        now.layout,
        { top: element.scrollTop, left: element.scrollLeft },
        to,
        link.at,
        height,
        target?.turn ?? 0,
      );
      element.scrollTop = scroll.top;
      element.scrollLeft = scroll.left;
    },
    [ask, keepBack, say],
  );

  const goBack = useCallback(() => {
    const was = backs.current;
    const last = was[was.length - 1];
    const { viewer: now } = latest.current;
    const element = now.element;
    if (!last || !element) return;
    keepBack(was.slice(0, -1));
    const to = scrollTo(now.layout, last);
    element.scrollTop = to.top;
    element.scrollLeft = to.left;
    element.focus({ preventScroll: true });
  }, [keepBack]);

  const answer = useCallback(
    (open: boolean) => {
      const was = asked.current;
      if (!was) return;
      ask(null);
      if (open) {
        window.pdf
          .openLink(was.doc, was.page, was.index)
          .catch(() => say('That link can’t be opened.'));
      }
      latest.current.viewer.element?.focus({ preventScroll: true });
    },
    [ask, say],
  );

  return { back, goBack, asking, answer, note, follow };
}

/** The links on the pages drawn now, placed in what the Viewer scrolls. */
export function LinkLayer({
  links,
  viewer,
  pages,
  docs,
}: {
  links: Links;
  viewer: Viewer;
  pages: readonly BoardPage[];
  docs: ReadonlyMap<PdfId, PdfInfo>;
}) {
  const { layout, drawn, sharp } = viewer;
  if (sharp <= 0) return null;
  const shown: number[] = [];
  for (let i = drawn.first; i < drawn.last; i++) shown.push(i);
  return (
    <>
      {shown.map((place) => {
        const each = pages[place];
        const box = layout.boxes[place];
        if (!each || !box || each.doc === null) return null;
        return (
          <PageLinks
            key={each.key}
            place={place}
            doc={each.doc}
            page={each.page}
            version={docs.get(each.doc)?.version ?? 0}
            size={each.size}
            turn={each.turn}
            box={box}
            scale={layout.scale}
            labels={docs.get(each.doc)?.pages}
            follow={links.follow}
          />
        );
      })}
    </>
  );
}

const PageLinks = memo(function PageLinks({
  place,
  doc,
  page,
  version,
  size,
  turn,
  box,
  scale,
  labels,
  follow,
}: {
  place: number;
  doc: PdfId;
  page: number;
  version: number;
  size: readonly [number, number];
  turn: BoardPage['turn'];
  box: ViewBox;
  scale: number;
  labels: PdfInfo['pages'] | undefined;
  follow: Links['follow'];
}) {
  const links = usePageLinks(doc, page, version);
  if (links.length === 0) return null;
  return (
    <>
      {links.map((link, index) => {
        const rect = boxOnView(link.box, size, turn, box, scale);
        const heard = linkHeard(
          link,
          link.kind === 'page' ? labels?.[link.page]?.label : undefined,
        );
        return (
          <button
            key={index}
            type="button"
            title={heard}
            aria-label={heard}
            onClick={(event) => {
              // The second click of a double click is on the page gone to.
              if (event.detail > 1) return;
              follow(place, link, index);
            }}
            className={`absolute rounded-[2px] outline-none hover:bg-accent/10 hover:ring-1 hover:ring-accent/40 focus-visible:ring-2 focus-visible:ring-accent ${
              // Only a link that opens a web page (or the mail app) shows
              // the pointing hand, as links do on the Mac; one that goes to
              // a page of the PDF keeps the arrow.
              link.kind === 'web' ? 'cursor-pointer' : ''
            }`}
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
          />
        );
      })}
    </>
  );
});

/** Back, over the bottom left of the pages, while there is somewhere to go
 *  back to; and a note when a link couldn't be followed. */
export function LinkBack({
  links,
  viewer,
  labels,
}: {
  links: Links;
  viewer: Viewer;
  labels: (place: number) => string;
}) {
  const last = links.back[links.back.length - 1];
  return (
    <>
      {last && (
        <button
          type="button"
          onClick={links.goBack}
          className="absolute bottom-4 left-4 z-20 flex h-7 items-center gap-1 rounded-full border border-line bg-canvas pr-3 pl-2 text-[12px] font-medium text-ink shadow-float hover:bg-card"
        >
          <ChevronLeft size={14} />
          Back to Page {labels(Math.min(last.page, viewer.count - 1))}
        </button>
      )}
      <div
        role="status"
        aria-live="polite"
        className={
          links.note
            ? 'pointer-events-none absolute bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-[12px] text-white shadow-float'
            : 'sr-only'
        }
      >
        {links.note}
      </div>
    </>
  );
}

/** Asks before a web or email link is opened, showing where it goes. */
export function LinkAsk({ links }: { links: Links }) {
  const { asking, answer } = links;
  const openButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (asking) openButton.current?.focus();
  }, [asking]);
  if (!asking) return null;
  const mail = asking.address.startsWith('mailto:');
  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-black/10 p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) answer(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-address`}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            answer(false);
            return;
          }
          // Tab goes between its two buttons and never into the pages
          // behind, which it covers until it is answered.
          if (event.key !== 'Tab') return;
          const buttons = [
            ...event.currentTarget.querySelectorAll<HTMLElement>('button'),
          ];
          const at = buttons.indexOf(document.activeElement as HTMLElement);
          event.preventDefault();
          const step = event.shiftKey ? -1 : 1;
          const next =
            at < 0 ? 0 : (at + step + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }}
        className="w-full max-w-90 rounded-xl border border-line bg-canvas p-4 shadow-float"
      >
        <div className="flex items-center gap-2">
          <Globe size={16} className="shrink-0 text-ink-soft" />
          <h2 id={`${id}-title`} className="text-[13px] font-semibold text-ink">
            {mail ? 'Write an Email?' : 'Open This Link?'}
          </h2>
        </div>
        <p className="mt-1.5 text-[12px] text-ink-soft">
          {mail
            ? 'This PDF links to an email address. It opens in your mail app.'
            : 'This PDF links to a page on the web. It opens in your browser.'}
        </p>
        <p
          id={`${id}-address`}
          className="mt-2 max-h-24 overflow-y-auto rounded-md bg-well px-2 py-1.5 font-mono text-[11.5px] break-all text-ink select-text"
        >
          {addressShown(asking.address)}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => answer(false)}
            className="h-7 rounded-md px-3 text-[12px] font-medium text-ink hover:bg-ink/5"
          >
            Cancel
          </button>
          <button
            ref={openButton}
            type="button"
            onClick={() => answer(true)}
            className="h-7 rounded-md bg-brand px-3 text-[12px] font-medium text-white hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {mail ? 'Write Email' : 'Open Link'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Links read, kept for the pages last shown. An id belongs to one window
// and a version goes up when its file is read again, so a key never stands
// for other links.

const KEEP = 64;
const known = new Map<string, PageLink[]>();
const none: PageLink[] = [];

function remember(key: string, links: PageLink[]) {
  known.delete(key);
  known.set(key, links);
  while (known.size > KEEP) known.delete(known.keys().next().value as string);
}

/** A page's links, once main has told them; none before, or if they can't
 *  be read. */
function usePageLinks(doc: PdfId, page: number, version: number): PageLink[] {
  const key = `${doc}@${version}:${page}`;
  const [read, setRead] = useState<{ key: string; links: PageLink[] } | null>(
    null,
  );
  const cached = known.get(key);

  useEffect(() => {
    if (known.has(key)) return;
    let live = true;
    const timer = setTimeout(() => {
      window.pdf
        .links(doc, page)
        .then((links) => {
          remember(key, links);
          if (live) setRead({ key, links });
        })
        // A page whose links can't be read is still shown, without them.
        .catch(() => {});
    }, ASK_AFTER);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [doc, page, key]);

  return cached ?? (read?.key === key ? read.links : none);
}
