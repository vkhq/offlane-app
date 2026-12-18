// SPDX-License-Identifier: GPL-3.0-or-later
// Go to Capture Cards, the launcher's command that gives the capture cards
// the keys: the way in for those who don't use the pointer, listed only
// while cards are on screen. The panel hides first, so it doesn't take the
// keys back as it goes, and the cards' window then takes them, as a click
// on a card gives them.
//
// No Electron import: the panel and the cards are passed in, so unit tests
// drive this with fakes.
import type { Acted } from 'offlane-core/shared/launcher/effects';
import type {
  ActionDescriptor,
  RunResult,
} from 'offlane-core/shared/launcher/types';

import { GO_TO_CARDS } from '../../shared/capture/cardScreen';

/** Said when the cards went before the command was run. */
export const NO_CARDS = 'No capture cards are on screen now';

export interface GoToCardsDeps {
  /** Whether capture cards are on screen now. */
  shown(): boolean;
  /** Gives the cards' window the keys; whether there were cards. */
  goTo(): boolean;
  /** Hides the launcher's panel. */
  hide(): Promise<void>;
}

/** Whether a row's id is the command's. */
export const isGoToCards = (itemId: unknown): boolean =>
  itemId === GO_TO_CARDS.id;

/** Whether a request from the page names the command. */
export const asksGoToCards = (request: unknown): boolean =>
  typeof request === 'object' &&
  request !== null &&
  isGoToCards((request as { itemId?: unknown }).itemId);

/** The command's one action, as the ⌘K panel lists it. */
export const goToCardsActions = (): ActionDescriptor[] => [
  { id: 'run', title: GO_TO_CARDS.title, group: 'main' },
];

/** The command, run from the page: untrusted. Only Run is offered, and
 *  only while cards are on screen; rejects with words for the person. */
export async function runGoToCards(
  request: unknown,
  deps: GoToCardsDeps,
): Promise<Acted<RunResult>> {
  const action =
    typeof request === 'object' && request !== null
      ? (request as { action?: unknown }).action
      : undefined;
  if (action !== 'run') throw new Error('That can’t be done to this row');
  if (!deps.shown()) throw new Error(NO_CARDS);
  await deps.hide();
  if (!deps.goTo()) throw new Error(NO_CARDS);
  return { value: { kind: 'done', hide: true }, effects: [] };
}
