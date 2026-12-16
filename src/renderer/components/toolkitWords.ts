// What a toolkit's card asks before it changes what is on the Mac: before
// a toolkit is removed, and before a build under a licence is installed.
// Words alone, so the unit tests load them.
import type {
  ToolkitStatus,
  ToolkitVariantOffer,
} from 'offlane-core/shared/toolkits';
import { formatBytes } from '../downloads';

/**
 * The name its Remove… button is read out by: each toolkit's own, as a
 * list of several would otherwise read as the same button again.
 */
export const removeButtonName = (toolkit: Pick<ToolkitStatus, 'name'>) =>
  `Remove ${toolkit.name} Toolkit…`;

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
    // It can't be undone: Return and Space keep the toolkit.
    focus: 'keep' as const,
  };
}

/**
 * What is said before a build under a licence is installed, either side of
 * the link to its licence: once, and plainly. The build is named only when
 * the toolkit has others to choose from; its size and source only when the
 * card's line above doesn't already say them (`sourceShown`).
 */
export function licenceWords(
  toolkit: Pick<ToolkitStatus, 'name' | 'offers'>,
  offer: ToolkitVariantOffer,
  sourceShown: boolean,
): { before: string; after: string } {
  const what =
    toolkit.offers.length > 1
      ? `The ${offer.name} build of the ${toolkit.name} toolkit`
      : `The ${toolkit.name} toolkit`;
  const source = sourceShown
    ? ''
    : ` It’s about ${formatBytes(offer.size)}, from ${offer.host}.`;
  return {
    before: `${what} isn’t part of this app, and comes under its own licence: the `,
    after: `.${source} It’s checked against a known fingerprint and installed for your account only.`,
  };
}
