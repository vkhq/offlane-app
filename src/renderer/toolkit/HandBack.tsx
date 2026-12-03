import { handBackLabel } from 'offlane-core/shared/launcher/window';
import { ChevronLeft } from '../components/icons';
import { smallButton } from './styles';

/**
 * Back to the app a tool was opened from in the launcher, once it has run:
 * Offlane hides, and macOS brings that app back. Named only where the
 * launcher knew its name; else just "Back".
 */
export function HandBack({ name, jobId }: { name: string; jobId?: string }) {
  return (
    <button
      type="button"
      title="Copy the result and go back to where you were"
      onClick={() => {
        window.windowActions?.handBack(jobId).catch((error: unknown) => {
          console.warn('Couldn’t go back:', error);
        });
      }}
      className={smallButton}
    >
      <ChevronLeft size={12} />
      {handBackLabel(name)}
    </button>
  );
}
