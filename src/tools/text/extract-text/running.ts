// SPDX-License-Identifier: GPL-3.0-or-later
// What Extract Text's result card says while a run is under way. Plain
// logic, so the unit tests load it.
import type { EngineOffer } from 'offlane-core/shared/engines';

/** Said while macOS reads a PDF's pages. */
export const TAKES_A_WHILE = 'This can take a few minutes.';

/**
 * What the card of a run on the file named `input`, read by `engine`, says
 * while it runs, or null for nothing: as macOS reads a PDF's pages, its
 * progress can stand still for a minute or more, which looks stuck
 * without a word. A picture is read in moments.
 */
export const runningNote = (
  input: string,
  engine: Pick<EngineOffer, 'kind'> | null,
): string | null =>
  engine?.kind === 'macos' && /\.pdf$/i.test(input) ? TAKES_A_WHILE : null;
