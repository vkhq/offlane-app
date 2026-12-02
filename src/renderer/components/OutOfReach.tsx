import type { Tool } from '../tools';
import { useOutOfReach } from '../toolkit/engines';

/**
 * A small quiet dot beside a tool in the sidebar when no engine of it can
 * run on this Mac, with the reason as its tooltip and for VoiceOver. The
 * tool still opens: its page says what to do.
 */
export function OutOfReachDot({ tool }: { tool: Pick<Tool, 'id'> }) {
  const why = useOutOfReach(tool);
  if (!why) return null;
  return (
    <span
      title={why.words}
      className="ml-auto size-1.5 shrink-0 rounded-full bg-ink-faint"
    >
      <span className="sr-only">{why.words}</span>
    </span>
  );
}
