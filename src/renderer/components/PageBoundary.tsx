import { Component, type ReactNode } from 'react';

import { button, zone } from '../toolkit/styles';
import { CircleAlert } from './icons';

/** Said in place of a page that failed. */
export const PAGE_FAILED = 'Something went wrong on this page.';

type Props = {
  /** The page's address: going to another one in the tab tries afresh. */
  path: string;
  /** Loads the tab again, as Reload in its menu does. */
  onReload: () => void;
  children: ReactNode;
};

type State = { failed: boolean; path: string };

/**
 * Holds one tab's page. An error thrown as a page is drawn, or by one of
 * its effects, takes away everything up to the nearest boundary: without
 * one that is the whole window. Here it is the page alone, which says so
 * and offers to load the tab again, while the sidebar and the other tabs
 * go on working. Only a class can be a boundary in React.
 */
export class PageBoundary extends Component<Props, State> {
  override state: State = { failed: false, path: this.props.path };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): State | null {
    return props.path === state.path
      ? null
      : { failed: false, path: props.path };
  }

  override componentDidCatch(error: unknown) {
    console.error('[page] failed:', error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex flex-1 items-center justify-center p-8">
        <div role="alert" className={`${zone} max-w-sm gap-3`}>
          <CircleAlert size={20} className="text-ink-faint" aria-hidden />
          <div className="flex flex-col gap-1 text-[13px]">
            <p className="font-medium text-ink">{PAGE_FAILED}</p>
            <p className="text-ink-soft">
              Your other tabs still work. Loading this one again starts it
              afresh.
            </p>
          </div>
          <button
            type="button"
            onClick={this.props.onReload}
            className={button}
          >
            Load Tab Again
          </button>
        </div>
      </main>
    );
  }
}
