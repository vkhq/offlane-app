import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';

import { useLeaveSession } from './sessions';
import {
  PageDrawnContext,
  TabContext,
  clearTabPage,
  seedTab,
} from './tabState';

/**
 * Starts the tab's page over, as a new tab would show it: everything it
 * kept with the tab is forgotten and the page is drawn anew, so nothing
 * that belonged to the file before can stay behind, whichever tool it is
 * and whatever it keeps. `values` are what the new page starts with, by
 * tab-state key: the file put in place of the one before. Null where a page
 * is shown outside the app's tabs.
 */
export type StartAfresh = (values?: Record<string, unknown>) => void;

export const StartAfreshContext = createContext<StartAfresh | null>(null);

/** Of a page's kept values, those that aren't about its file: the app it
 *  was opened from, to go back to, what is said as the new page shows, and
 *  a recording left from before that hasn't been answered yet. */
const STAYS = ['view:handBack', 'view:notice', 'view:leftover'];

/** The control a page starts from, which takes the focus once it has
 *  started over: Browse, the link's field, Record, a file's own menu. */
const FIRST_CONTROL = 'main [data-first-control]';

const focusFree = () =>
  !document.activeElement || document.activeElement === document.body;

/**
 * A tool's page, which can start over (see StartAfresh). It goes from the
 * screen first, saving to its session what it hasn't yet, and only then are
 * its values cleared and the new page drawn, so nothing the old one still
 * had to write can reach the new one.
 */
export function FreshPage({ children }: { children: ReactNode }) {
  const tabId = useContext(TabContext);
  const { pathname } = useLocation();
  const leaveSession = useLeaveSession();
  const [leaving, setLeaving] = useState<{
    values: Record<string, unknown>;
  } | null>(null);
  const [drawn, setDrawn] = useState({ over: false });
  /** The new page's first control is to take the focus. */
  const focusFirst = useRef(false);

  const startAfresh = useCallback<StartAfresh>(
    (values) => {
      drawn.over = true;
      // A file dropped while nothing had the focus leaves it so.
      focusFirst.current ||= !values || !focusFree();
      setLeaving({ values: values ?? {} });
    },
    [drawn],
  );

  useEffect(() => {
    if (!leaving) return;
    leaveSession();
    clearTabPage(tabId, pathname, STAYS);
    seedTab(tabId, pathname, leaving.values);
    setDrawn({ over: false });
    setLeaving(null);
  }, [leaving, leaveSession, tabId, pathname]);

  useEffect(() => {
    if (leaving || !focusFirst.current) return;
    focusFirst.current = false;
    // The canvas is hidden until it has placed its camera, and what is
    // hidden can't take the focus, so this waits a few frames at most.
    let frame = 0;
    let tries = 0;
    const focus = () => {
      if (!focusFree()) return;
      const first = document.querySelector<HTMLElement>(FIRST_CONTROL);
      if (first?.checkVisibility({ visibilityProperty: true })) {
        first.focus({ preventScroll: true });
      } else if (++tries < 60) frame = requestAnimationFrame(focus);
    };
    focus();
    return () => cancelAnimationFrame(frame);
  }, [leaving]);

  return (
    <StartAfreshContext value={startAfresh}>
      <PageDrawnContext value={drawn}>
        {leaving ? null : children}
      </PageDrawnContext>
    </StartAfreshContext>
  );
}
