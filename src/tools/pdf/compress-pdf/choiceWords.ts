// SPDX-License-Identifier: GPL-3.0-or-later
// How one of Compress PDF's quality choices is said: the line under its
// title, and its name as VoiceOver reads it. The name is put together
// here, from the same line the screen shows, so the two can't differ: left
// to the label's own words, the title and the dpi ran together ("Smaller96
// dpi") and the name stayed at "Working out its size…" after the size was
// on the screen. Pure, so the tests load it.

/** Said under a choice until its likely size is known. */
export const WORKING_OUT = 'Working out its size…';

/**
 * The line under a choice's title: its likely size and saving once known
 * (`saving`, which also says when the file can't get smaller), else why
 * the size couldn't be worked out (`failure`), else that it is being
 * worked out.
 */
export const choiceLine = (
  saving: string | null,
  failure: string | null,
): string => saving ?? failure ?? WORKING_OUT;

/** A choice's resolution as the screen says it: "96 dpi". */
export const dpiWords = (dpi: number): string => `${dpi} dpi`;

/**
 * A choice's name for VoiceOver: its title, its resolution and its line,
 * each set off by a comma, which is heard as a pause: "Smaller, 96 dpi,
 * Already as small as it gets."
 */
export const choiceName = (title: string, dpi: number, line: string): string =>
  [title, dpiWords(dpi), line].join(', ');
