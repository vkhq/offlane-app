// SPDX-License-Identifier: GPL-3.0-or-later
// What Make Easier to Follow's page says of a recording, and the list of
// its zooms turned off. Pure: no Electron, Node or React.
import type { NotedOfRecording } from 'offlane-core/shared/types';

const count = (many: number, one: string) =>
  `${many} ${many === 1 ? one : `${one}s`}`;

/** What was noted, in a line: its clicks, and its shortcuts where they
 *  were noted at all. */
export const notedWords = ({ clicks, shortcuts, keys }: NotedOfRecording) =>
  keys === 'on'
    ? `${count(clicks, 'click')}, ${count(shortcuts, 'shortcut')}`
    : `${count(clicks, 'click')}, shortcuts not noted`;

/** The zooms turned off once `number` is turned on or off, in order. */
export const turned = (
  off: readonly number[],
  number: number,
  on: boolean,
): number[] => {
  const others = off.filter((one) => one !== number);
  return on ? others : [...others, number].sort((a, b) => a - b);
};
