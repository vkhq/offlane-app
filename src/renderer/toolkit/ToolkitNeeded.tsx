import type { ToolkitStatus } from 'offlane-core/shared/toolkits';
import { ToolkitCard } from '../components/Toolkits';

/**
 * Shown in place of a tool's button when the engine its run would use
 * needs a toolkit that isn't installed: FFmpeg's engine, or macOS's
 * hearing speech in a file whose sound only FFmpeg can take out. What it
 * needs, with the way to install it, as Settings shows it; the button
 * comes back as soon as it is in. On macOS's engine alone, none is asked
 * for.
 */
export function ToolkitNeeded({
  toolkits,
  because,
}: {
  toolkits: ToolkitStatus[];
  /** Why the engine chosen needs them, said first, if it isn't plain. */
  because?: string | null;
}) {
  const names = toolkits.map((toolkit) => toolkit.name).join(' and ');
  return (
    <div
      data-toolkit-needed
      className="flex w-full max-w-96 flex-col gap-2 rounded-[14px] bg-group px-5 py-4"
    >
      <p className="text-[13px] leading-5 text-ink">
        {because && `${because} `}This needs the {names} toolkit
        {toolkits.length > 1 ? 's' : ''}.
      </p>
      {toolkits.map((toolkit) => (
        <ToolkitCard key={toolkit.id} toolkit={toolkit} />
      ))}
    </div>
  );
}
