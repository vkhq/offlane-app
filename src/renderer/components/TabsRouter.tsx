import { type ReactNode, useMemo } from 'react';
import { type Navigator, Router, createPath } from 'react-router-dom';

import { basename } from '../app/basename';
import { addressOf, pageAt } from './tabs';

const nowhere = () => {};

/**
 * The router, which only follows the tabs: its location is the page of the
 * tab showing, at once, and a link followed changes the tabs, there and
 * then (`go`). It keeps no location of its own: one that caught up with the
 * tabs a moment late was once taken for a link, and turned the tab then
 * showing into another.
 */
export function TabsRouter({
  path,
  go,
  children,
}: {
  /** The page of the tab showing. */
  path: string;
  go: (to: string) => void;
  children: ReactNode;
}) {
  const navigator = useMemo<Navigator>(() => {
    const createHref: Navigator['createHref'] = (to) =>
      typeof to === 'string' ? to : createPath(to);
    const follow: Navigator['push'] = (to) => go(pageAt(createHref(to)));
    return {
      createHref,
      push: follow,
      replace: follow,
      // Back and Forward are each tab's own (see `step` in tabs.ts).
      go: nowhere,
    };
  }, [go]);
  return (
    <Router
      basename={basename}
      location={addressOf(path)}
      navigator={navigator}
    >
      {children}
    </Router>
  );
}
