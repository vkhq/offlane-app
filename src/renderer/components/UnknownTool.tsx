import { Link } from 'react-router-dom';

import { CircleAlert } from './icons';
import { smallButton, zone } from '../toolkit/styles';

/** Said where a tool's page was asked for that this app doesn't have. */
export const UNKNOWN_TOOL = 'This tool isn’t in this version of the app yet.';

/**
 * Stands in for the page of a tool this app doesn't have: one the core
 * offers (from the launcher, with files held) before the app has its page,
 * or one an old tab or History names that is gone. It says so, rather than
 * going to Home without a word, so files sent to it aren't lost silently.
 */
export function UnknownTool() {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className={`${zone} max-w-sm gap-3`}>
        <CircleAlert size={20} className="text-ink-faint" aria-hidden />
        <p role="status" className="text-[13px] text-ink-soft">
          {UNKNOWN_TOOL}
        </p>
        <Link to="/" replace className={smallButton}>
          Go to Home
        </Link>
      </div>
    </div>
  );
}
