// The tools that can be run straight from the launcher, with the options
// they start with. No Electron, Node or React imports.

export interface QuickTool {
  /** What it does, as its action: "Mute". */
  action: string;
  /** What it is doing, as its card says: "Muting". */
  doing: string;
  /** What it did: "Muted". */
  done: string;
  /** The same in History, in its page's words. */
  history: string;
  /** What it makes: files of that kind gain nothing from it. */
  makes?: string;
}

/**
 * By tool id. Those with a back end and no editor: an editor is where the
 * person says what they want, so without it there is nothing to run. Not
 * one that joins its files (Merge Videos), which needs them in order. Main
 * can't see a tool's page, so they are listed; a unit test keeps this to
 * the tools there are.
 */
export const QUICK_TOOLS: Readonly<Record<string, QuickTool>> = {
  'compress-video': {
    action: 'Compress',
    doing: 'Compressing',
    done: 'Compressed',
    history: 'Compressed',
  },
  'mute-video': {
    action: 'Mute',
    doing: 'Muting',
    done: 'Muted',
    history: 'Muted video',
  },
  'clean-up-audio': {
    action: 'Clean Up Audio',
    doing: 'Cleaning up',
    done: 'Cleaned up',
    history: 'Cleaned up',
  },
  'convert-audio': {
    action: 'Convert to MP3',
    doing: 'Converting',
    done: 'Converted',
    history: 'Converted',
    makes: 'mp3',
  },
  'convert-video': {
    action: 'Convert to MP4',
    doing: 'Converting',
    done: 'Converted',
    history: 'Converted',
    makes: 'mp4',
  },
  'convert-images': {
    action: 'Convert to JPEG',
    doing: 'Converting',
    done: 'Converted',
    history: 'Converted',
    makes: 'jpg',
  },
  'compress-images': {
    action: 'Compress',
    doing: 'Compressing',
    done: 'Compressed',
    history: 'Compressed',
  },
  'resize-images': {
    action: 'Resize',
    doing: 'Resizing',
    done: 'Resized',
    history: 'Resized',
  },
  'rotate-images': {
    action: 'Rotate',
    doing: 'Rotating',
    done: 'Rotated',
    history: 'Rotated',
  },
  'remove-metadata': {
    action: 'Remove Metadata',
    doing: 'Removing metadata from',
    done: 'Removed metadata from',
    history: 'Metadata removed',
  },
};

/** The quick tools, of those that take some files, that do anything to
 *  them. */
export function quickToolsFor(
  toolIds: readonly string[],
  names: readonly string[],
): string[] {
  return toolIds.filter((id) => {
    if (!Object.hasOwn(QUICK_TOOLS, id)) return false;
    const { makes } = QUICK_TOOLS[id];
    return (
      !makes || names.some((name) => !name.toLowerCase().endsWith(`.${makes}`))
    );
  });
}

/** A quick tool's action, as the ⌘K panel lists it. */
export const quickTitle = (toolId: string) =>
  `${QUICK_TOOLS[toolId]?.action ?? toolId} (defaults)`;
