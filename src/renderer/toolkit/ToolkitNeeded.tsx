import type { ToolkitStatus } from 'offlane-core/shared/toolkits';
import { ToolkitCard } from '../components/Toolkits';
import { toolkitNeededWords } from './readiness';

/**
 * Shown in place of a tool's button when the engine its run would use
 * needs a toolkit that isn't installed: FFmpeg's engine, or macOS's
 * hearing speech in a file whose sound only FFmpeg can take out. What it
 * needs, with the way to install it, as Settings shows it; the button
 * comes back as soon as it is in. On macOS's engine alone, none is asked
 * for. A tool that needs one only for some files (Convert to PDF's Office
 * files) asks for it once one is chosen, and says which. A little wider
 * than a reason card, as a toolkit's name, contents, size and source sit
 * beside its Install button.
 */
export function ToolkitNeeded({
  toolkits,
  because,
  files,
  total,
}: {
  toolkits: ToolkitStatus[];
  /** Why the engine chosen needs them, said first, if it isn't plain. */
  because?: string | null;
  /** The files that need them, when only some files do. */
  files?: readonly string[];
  /** How many files it has, those included. */
  total?: number;
}) {
  const words = toolkitNeededWords(
    toolkits.map((toolkit) => toolkit.name),
    files,
    total,
  );
  return (
    <div
      data-toolkit-needed
      className="flex w-full max-w-110 flex-col gap-2 rounded-[14px] bg-group px-5 py-4"
    >
      <p className="text-[13px] leading-5 text-ink">
        {because && `${because} `}
        {words}
      </p>
      {toolkits.map((toolkit) => (
        <ToolkitCard key={toolkit.id} toolkit={toolkit} />
      ))}
    </div>
  );
}
