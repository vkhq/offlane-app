// What a toolkit's card asks before it changes what is on the Mac: before
// a toolkit is removed, and before a build under a licence is installed.
// Words alone, so the unit tests load them.
import type { ToolkitStatus } from 'offlane-core/shared/toolkits';
import { formatBytes } from '../downloads';

/**
 * What is asked before a toolkit is removed, as removing it deletes it at
 * once: its name, and the room it gives back, when that is known.
 */
export function removeToolkitWords(
  toolkit: Pick<ToolkitStatus, 'name' | 'installed'>,
) {
  const size = toolkit.installed?.size;
  return {
    title: `Remove the ${toolkit.name} Toolkit?`,
    body: `${size ? `Removing it frees ${formatBytes(size)}. ` : ''}The tools that run on it won’t work until it’s installed again.`,
    confirm: 'Remove',
    keep: 'Cancel',
  };
}
