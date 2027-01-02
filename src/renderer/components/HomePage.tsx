import {
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';

import { useTabScroll, useTabState, useTabView } from '../tabState';
import { matches, named } from 'offlane-core/shared/launcher/rank';
import { useListedGroups } from '../externalTools';
import { COMING_SOON, soonLast } from '../toolkit/readiness';
import { useOutOfReach } from '../toolkit/engines';
import { useReadyIds } from '../toolkit/ready';
import { type Tool, type ToolGroup, toolGroups } from '../tools';
import { hasModifier } from './keys';
import { ActionsFor } from './ActionsFor';
import { arrowTarget } from './cardKeys';
import { RotatingPlaceholder } from './RotatingPlaceholder';
import { homeLine } from './homeLine';
import { toolColors } from './toolColors';
import {
  ChevronLeft,
  ChevronRight,
  GalleryHorizontal,
  LayoutGrid,
  LayoutList,
  Search,
} from './icons';
import { ToolkitBadge } from './Toolkits';
import { AskCard } from '../usage/AskCard';
import { AccountCard } from '../settings/account/HomeCard';
import { FolderCard } from '../settings/folder/FolderSteps';

/**
 * How a group's tools are laid out: one scrolling row of cards, wrapping rows
 * of cards, or a compact list, one tool to a line.
 */
type View = 'carousel' | 'grid' | 'list';

const views = [
  { view: 'carousel', label: 'Carousel view', icon: GalleryHorizontal },
  { view: 'grid', label: 'Grid view', icon: LayoutGrid },
  { view: 'list', label: 'List view', icon: LayoutList },
] as const;

// The choice is remembered on this computer.
const viewKey = 'home-view';

const savedView = (): View => {
  try {
    const saved = localStorage.getItem(viewKey);
    return views.find(({ view }) => view === saved)?.view ?? 'carousel';
  } catch {
    return 'carousel';
  }
};

/** What marks a tool's link, a card or a row, by the tool's id, and its name
 *  inside it. */
const CARD = '[data-home-tool]';
const NAME = '[data-home-name]';

/** The tool's link `target` is in, if any. */
const cardOf = (target: EventTarget) =>
  (target as Element).closest<HTMLElement>(CARD);

/** Whether none of a card is past the top or the bottom of `area`, but for a
 *  part of a pixel, as a scroll is put back to. */
const isWholeIn = (card: HTMLElement, area: HTMLElement) => {
  const box = card.getBoundingClientRect();
  const edge = area.getBoundingClientRect();
  return box.top > edge.top - 1 && box.bottom < edge.bottom + 1;
};

/** Whether a tool's name doesn't fit, and is drawn cut short. Its text is
 *  measured, as scrollWidth is in whole pixels and a name that is too wide by
 *  a part of one is cut too. */
const isNameCut = (card: HTMLElement) => {
  const name = card.querySelector(NAME);
  if (!name) return false;
  const text = document.createRange();
  text.selectNodeContents(name);
  return (
    text.getBoundingClientRect().width > name.getBoundingClientRect().width
  );
};

/**
 * What a tool's link says under the pointer: its name in full where that is
 * drawn cut short, looked at as the pointer comes, and why it can't run here.
 */
function useCardTitle(name: string, why: string | undefined) {
  const [cut, setCut] = useState(false);
  return {
    title: [cut && name, why].filter(Boolean).join('\n') || undefined,
    onPointerEnter: (event: { currentTarget: HTMLElement }) =>
      setCut(isNameCut(event.currentTarget)),
  };
}

/** The landing page: a colourful welcome, then every tool, group by group. */
export function HomePage() {
  const [query, setQuery] = useTabState('query', '');
  const [view, setView] = useState(savedView);

  const chooseView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(viewKey, next);
    } catch {
      // Storage is unavailable; the choice still holds for this session.
    }
  };

  const searchField = useRef<HTMLInputElement>(null);
  // The tool opened from here by the keyboard as Home was left: the focus
  // comes back to it, and otherwise goes to the search field.
  const opened = useTabView<string | null>('opened');
  const [returnTo] = useState(() => opened.read() ?? null);
  // Whether the search field is focused, kept in state rather than left to
  // :focus-within. The field autofocuses, so it starts out focused and is
  // drawn lifted from the first frame; :focus-within only matches once the
  // focus lands, a moment after the page shows, which animated it in.
  const [searchFocused, setSearchFocused] = useState(returnTo === null);
  useEffect(() => {
    setSearchFocused(document.activeElement === searchField.current);
  }, []);
  const scroller = useRef<HTMLDivElement>(null);
  useTabScroll(scroller);

  const column = useRef<HTMLDivElement>(null);
  const cards = () => [
    ...(column.current?.querySelectorAll<HTMLElement>(CARD) ?? []),
  ];
  // After the scroll is put back, above, so a card still whole in view there
  // moves nothing: it is only brought in sideways, in a row that had been
  // scrolled, before it has the focus, as the room a focused card keeps for
  // its ring could move the page by a little. One cut by the page's edge is
  // brought in once it has the focus, with that room.
  useLayoutEffect(() => {
    if (returnTo === null) return;
    opened.write(null);
    const card = cards().find((one) => one.dataset.homeTool === returnTo);
    const area = scroller.current;
    // A tool no longer listed leaves the focus to the search field.
    if (!card || !area) {
      searchField.current?.focus({ preventScroll: true });
      return;
    }
    const bringIn = () =>
      card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const whole = isWholeIn(card, area);
    if (whole) bringIn();
    // The keyboard opened it, so its ring shows however Home was come back
    // to.
    card.focus({ preventScroll: true, focusVisible: true });
    if (!whole) bringIn();
  }, [returnTo, opened]);

  // A click with no pointer behind it is ↵, or VoiceOver's own press. The
  // link has taken it by now if it is the one that leaves Home.
  const onCardClick = (event: ReactMouseEvent) => {
    const card = cardOf(event.target);
    if (card && event.detail === 0 && event.defaultPrevented) {
      opened.write(card.dataset.homeTool ?? null);
    }
  };

  const onCardKey = (event: ReactKeyboardEvent) => {
    const all = cards();
    const at = all.indexOf(cardOf(event.target)!);
    const to = arrowTarget(
      event,
      all.map((card) => card.getBoundingClientRect()),
      at,
      view === 'list',
    );
    if (to === null) return;
    event.preventDefault();
    all[to].focus({ preventScroll: true });
    all[to].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  // A tooltip only comes to the pointer, so a cut name is shown in full
  // beside the card the keyboard is on.
  const nameTip = useRef<HTMLDivElement>(null);
  const showName = (event: FocusEvent) => {
    const card = cardOf(event.target);
    const tip = nameTip.current;
    if (!card || !tip || !card.matches(':focus-visible')) return;
    if (!isNameCut(card)) return;
    tip.textContent = card.querySelector(NAME)!.textContent;
    tip.showPopover({ source: card });
  };
  const hideName = () => nameTip.current?.hidePopover?.();

  // Cmd+F jumps to the search field and selects what is in it, as Find does.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const field = searchField.current;
      if (!hasModifier(event) || event.shiftKey || event.altKey) return;
      if (event.code !== 'KeyF' || !field) return;
      event.preventDefault();
      field.focus();
      field.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const needle = query.trim().toLowerCase();

  // Searching narrows every row to the tools that match, as the launcher
  // matches them, in their order.
  // A tool waiting to be turned on in Settings isn't listed.
  // Tools that can't run yet come after the rest of their group, marked
  // "Coming soon", once that is known.
  const listed = useListedGroups(toolGroups);
  const ready = useReadyIds();
  const groups = listed
    .map((group) => ({
      ...group,
      tools: soonLast(
        group.tools.filter((tool) => !needle || matches(needle, named(tool))),
        ready,
      ).map(({ tool }) => tool),
    }))
    .filter((group) => group.tools.length > 0);

  return (
    // Plain white: the window frame around it carries the app's colour.
    // Marked as Home, so a tool opened by one of its links is counted as
    // opened from here (see `useToolLinkReports`).
    <main
      data-opens-via="home"
      className="relative flex min-w-0 flex-1 flex-col"
    >
      <div ref={scroller} className="relative flex-1 overflow-y-auto pb-10">
        <div className="relative flex h-72 flex-col items-center justify-end px-10 pb-8 text-center">
          <h1 className="font-serif text-[36px] leading-tight font-semibold tracking-[-0.02em]">
            What would you like to do?
          </h1>
          <p className="pt-2 text-[14px] text-ink/70">{homeLine(listed)}</p>
          {/* Borderless like the cards below it: a faint grey fill at rest,
              solid white and lifted on a shadow while focused. */}
          <label
            className={`mt-6 flex h-12 w-full max-w-110 items-center gap-2.5 rounded-full px-4 text-ink-soft transition-[background-color,box-shadow] duration-500 ease-out motion-reduce:transition-none ${
              searchFocused ? 'bg-canvas shadow-float' : 'bg-ink/5'
            }`}
          >
            <Search size={17} className="shrink-0" />
            <span className="relative flex min-w-0 flex-1 self-stretch">
              {query === '' && <RotatingPlaceholder />}
              <input
                ref={searchField}
                type="search"
                autoFocus={returnTo === null}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                aria-label="Search tools"
                className="relative min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none select-text"
              />
            </span>
          </label>
        </div>

        <AskCard />
        {/* Not Now, or a folder chosen on its screens, takes the card
            away with the button that had the focus, so the focus goes
            back to the search field. */}
        <FolderCard afterGone={() => searchField.current?.focus()} />
        <AccountCard />

        {/* The column every row sits in, centred. For cards it is sized so
            they come out at 80% of the width four would have filling the
            space between the 40px gutters: with the 72px of gaps that is 80%
            of the space plus 30.4px, at most 977.6px, cards 206px across. The
            list is at most 752px, so a tool's name and description stay
            close. The side gutter lives here, so rows run edge to edge
            inside it. */}
        <div
          ref={column}
          onClick={onCardClick}
          onKeyDown={onCardKey}
          onFocus={showName}
          onBlur={hideName}
          className={`relative mx-auto px-10 ${
            view === 'list'
              ? 'w-full max-w-208'
              : 'w-[calc(80%+30.4px)] max-w-[977.6px]'
          }`}
        >
          {/* The view toggle rides on the first group's heading line rather
              than a row of its own, so the rows start close under search. */}
          {groups.map((group, index) => (
            <ToolGroupSection
              key={group.name}
              group={group}
              view={view}
              ready={ready}
              aside={
                index === 0 && (
                  <div
                    role="radiogroup"
                    aria-label="View"
                    className="flex gap-0.5 rounded-lg bg-group p-0.5"
                  >
                    {views.map(({ view: option, label, icon: Icon }) => (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={view === option}
                        aria-label={label}
                        title={label}
                        onClick={() => chooseView(option)}
                        className={`grid h-7 w-8 place-items-center rounded-md ${
                          view === option
                            ? 'bg-canvas shadow-float'
                            : 'text-ink-soft'
                        }`}
                      >
                        <Icon size={16} />
                      </button>
                    ))}
                  </div>
                )
              }
            />
          ))}
          {groups.length === 0 && (
            <p className="pt-16 text-center text-ink-soft">
              No tools match &ldquo;{query.trim()}&rdquo;.
            </p>
          )}
        </div>
      </div>
      {/* Over everything, so a row that scrolls sideways doesn't cut it off,
          and under the card that has the focus, or over it where there is no
          room. Hidden from VoiceOver, which reads the card's whole name. */}
      <div
        ref={nameTip}
        popover="manual"
        aria-hidden
        className="pointer-events-none inset-auto my-2 max-w-60 rounded-md bg-popup px-2 py-1 text-[12px] text-ink shadow-popup [position-area:bottom] [position-try-fallbacks:flip-block] [position-visibility:anchors-visible]"
      />
      <ActionsFor />
    </main>
  );
}

const arrow =
  'grid size-7 place-items-center rounded-full bg-group text-ink-soft';

function ToolGroupSection({
  group,
  view,
  ready,
  aside,
}: {
  group: ToolGroup;
  view: View;
  /** The tools that can run; null while that isn't known. */
  ready: ReadonlySet<string> | null;
  /** Shown at the end of the heading line, before any arrows. */
  aside?: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  // How far the row is scrolled sideways, kept with the tab. In the other
  // views it has nowhere to scroll, and its place waits for the carousel.
  const place = useTabView<number>(`row:${group.name}`);
  const carousel = view === 'carousel';
  // Put back before the page is painted, and before the focus goes to a card,
  // which the page sees to after its rows. Also as cards that can't run yet
  // have just moved to the end, since the row follows the one it was snapped
  // to. A row that no longer reaches its place goes as far as it can, and is
  // kept there, so it never jumps ahead of where it was last seen.
  const known = ready !== null;
  useLayoutEffect(() => {
    const row = track.current;
    if (!row || !carousel) return;
    row.scrollTo({ left: place.read() ?? 0, behavior: 'instant' });
    place.write(row.scrollLeft);
  }, [known, carousel, place]);
  // A row shows four cards, so only a longer carousel has anywhere to scroll.
  const scrolls = carousel && group.tools.length > 4;

  // One click moves a whole page: the four cards showing, plus the 24px gap,
  // less the track's 16px padding on either side.
  const scroll = (direction: 1 | -1) =>
    track.current?.scrollBy({
      left: direction * (track.current.clientWidth - 32 + 24),
      behavior: 'smooth',
    });

  return (
    <section className="pt-8">
      {/* The minimum height keeps headings level with or without arrows. */}
      {/* Raised, so the carousel's padding below cannot cover the arrows. */}
      <div className="relative z-10 flex min-h-10 items-center gap-2 pb-3">
        <h2 className="flex-1 text-[15px] font-semibold">
          {group.name}
          <span className="pl-2 font-medium text-ink-faint">
            {group.tools.length}
          </span>
        </h2>
        {aside && <div className={scrolls ? 'mr-2' : ''}>{aside}</div>}
        {scrolls && (
          <>
            <button
              type="button"
              aria-label={`Scroll ${group.name} back`}
              onClick={() => scroll(-1)}
              className={arrow}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              aria-label={`Scroll ${group.name} forward`}
              onClick={() => scroll(1)}
              className={arrow}
            >
              <ChevronRight size={16} />
            </button>
          </>
        )}
      </div>

      {view === 'list' ? (
        <div className="flex flex-col">
          {group.tools.map((tool) => (
            <ToolRow
              key={tool.id}
              tool={tool}
              soon={ready !== null && !ready.has(tool.id)}
            />
          ))}
        </div>
      ) : (
        // The carousel scrolls sideways, which clips it top and bottom too, so
        // it is padded, and pulled back out by as much, to leave room for a
        // hovered card's scale and shadow. The sides take 16px, less than the
        // 24px gap, so no sliver of the next card shows past the fourth.
        <div
          ref={track}
          onScroll={
            carousel
              ? (event) => place.write(event.currentTarget.scrollLeft)
              : undefined
          }
          className={
            view === 'grid'
              ? 'flex flex-wrap gap-6'
              : 'no-scrollbar -mx-4 -mt-4 -mb-10 flex snap-x scroll-px-4 gap-6 overflow-x-auto px-4 pt-4 pb-10'
          }
        >
          {group.tools.map((tool) => (
            <ToolCard
              key={tool.id}
              tool={tool}
              soon={ready !== null && !ready.has(tool.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * A tool's card: its banner filling a tall frame, softly blurred and shaded
 * at the bottom, with its name and description laid over it.
 */
function ToolCard({ tool, soon }: { tool: Tool; soon: boolean }) {
  // One this Mac can't run on any engine is dimmed too, saying why.
  const why = useOutOfReach(tool);
  const mark = soon ? COMING_SOON : why?.short;
  const titled = useCardTitle(tool.name, soon ? undefined : why?.words);
  // The banner loads lazily, as its card nears the screen. Until it has
  // loaded the card is a plain light grey, so it is never an empty frame; the
  // banner then fades in over it, with the text, and the grey goes once it
  // has. White text over the grey would not read, so it waits too.
  const [bannerLoaded, setBannerLoaded] = useState(false);
  const [bannerShown, setBannerShown] = useState(false);
  // A banner already in the cache, as on coming back to Home, is ready before
  // the first paint: show it at once rather than fading it in again.
  const banner = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    if (banner.current?.complete && banner.current.naturalWidth > 0) {
      setBannerLoaded(true);
      setBannerShown(true);
    }
  }, []);
  const onBannerLoad = () => {
    setBannerLoaded(true);
    // With reduced motion there is no fade, so no transitionend to wait for.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setBannerShown(true);
    }
  };

  return (
    <Link
      to={`/${tool.id}`}
      draggable={false}
      data-home-tool={tool.id}
      style={toolColors(tool)}
      {...titled}
      // A quarter of the row, less its share of the three 24px gaps. Under
      // the pointer, or in focus, it grows slightly and lifts on a shadow,
      // faded in from a clear one of the same shape so the filter animates.
      // In focus it also has the window's own ring, as the toolbar's
      // buttons do, in the card's shape, and keeps room for it from the
      // edge of the page.
      className="card-ring group w-[calc((100%-72px)/4)] shrink-0 snap-start drop-shadow-[0_12px_14px_rgb(0_0_0/0)] transition-[scale,filter] duration-300 ease-out hover:scale-[1.03] hover:drop-shadow-card-hover focus-visible:scroll-my-2 focus-visible:scale-[1.03] focus-visible:drop-shadow-card-hover motion-reduce:transition-none"
    >
      {/* Shaped by a squircle mask, which clips the image. The grey shows
          only until a banner has faded in, so it cannot fringe the image's
          curved edge. A tool with no banner shows its gradient instead.
          One that can't run yet, or can't run on this Mac, still opens, to
          say so, but is dimmed; its ring isn't. */}
      <div
        className={`squircle @container relative aspect-square overflow-hidden ${
          mark ? 'opacity-60' : ''
        } ${
          !tool.banner
            ? 'bg-linear-to-br from-(--gradient-from) to-(--gradient-to)'
            : bannerShown
              ? ''
              : 'bg-group'
        }`}
      >
        {tool.banner && (
          <img
            src={tool.banner}
            alt=""
            draggable={false}
            ref={banner}
            loading="lazy"
            decoding="async"
            onLoad={onBannerLoad}
            onTransitionEnd={() => setBannerShown(true)}
            className={`absolute inset-0 size-full object-cover transition-opacity duration-300 ease-out motion-reduce:transition-none ${
              bannerLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
        {/* The banner carries its own blur and shade, baked in by npm run
            banners in a deep tone of its colours. A card with no banner
            shades its gradient here so the text still reads. */}
        {!tool.banner && (
          <div className="absolute inset-x-0 bottom-0 h-3/4 bg-linear-to-t from-black/80 via-black/50 to-transparent" />
        )}

        {/* In a corner of its own, so the name keeps its room: on one
            line, and left out on a card too small for it above the name,
            which is then only dimmed (the tooltip still says why). */}
        {mark && (
          <p className="absolute top-5 right-5 max-w-[calc(100%-40px)] truncate rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-medium text-white @max-[160px]:hidden">
            {mark}
          </p>
        )}

        {/* Inset 20px: the squircle curves in past a 16px inset near its
            corners, which would clip the description. The words keep their
            size as the card shrinks with the window, so on a small one the
            name is above the picture's own shade. A shade of the words' own
            goes up with them, the stronger the smaller the card and no more
            than they need, so they always read at 4.5:1. */}
        <div
          className={`absolute inset-x-0 bottom-0 p-5 text-white transition-opacity duration-300 ease-out motion-reduce:transition-none ${
            !tool.banner || bannerLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="words-shade absolute inset-x-0 bottom-0 [--words-shade:0.53] @min-[130px]:[--words-shade:0.49] @min-[150px]:[--words-shade:0.39] @min-[168px]:[--words-shade:0.32] @min-[190px]:[--words-shade:0.25]" />
          <p
            data-home-name
            className="relative truncate text-[14px] leading-tight font-semibold tracking-[-0.01em]"
          >
            {tool.name}
          </p>
          {/* Always three lines tall (3 x the 1.375 line height), however
              many it fills, so every card's name sits at the same height. */}
          <p className="relative line-clamp-3 h-[4.125em] box-content pt-1 text-[12px] leading-snug text-white/90">
            {tool.description}
          </p>
        </div>
      </div>
    </Link>
  );
}

/** A tool in the list view: its icon, name and description on one line. */
function ToolRow({ tool, soon }: { tool: Tool; soon: boolean }) {
  const Icon = tool.icon;
  const why = useOutOfReach(tool);
  const mark = soon ? COMING_SOON : why?.short;
  const titled = useCardTitle(tool.name, soon ? undefined : why?.words);

  return (
    <Link
      to={`/${tool.id}`}
      draggable={false}
      data-home-tool={tool.id}
      {...titled}
      // In focus it keeps room for its ring from the edge of the page.
      className={`group flex h-10 items-center gap-2.5 rounded-lg px-2 hover:bg-ink/3 focus-visible:scroll-my-2 ${
        mark ? 'opacity-60' : ''
      }`}
    >
      <Icon size={17} className="shrink-0 text-ink-soft group-hover:text-ink" />
      <span
        data-home-name
        className="w-56 shrink-0 truncate text-[14px] font-semibold"
      >
        {tool.name}
      </span>
      <span className="min-w-0 flex-1 truncate text-[14px] text-ink-soft">
        {tool.description}
      </span>
      {mark && (
        <span className="shrink-0 text-[12px] text-ink-faint">{mark}</span>
      )}
      <ToolkitBadge tool={tool} />
      <ChevronRight
        size={14}
        className="shrink-0 text-ink-faint opacity-0 group-hover:opacity-100"
      />
    </Link>
  );
}
