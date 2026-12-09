// SPDX-License-Identifier: GPL-3.0-or-later
// Record Audio's System Audio and Both, and Record Meeting: the page asks
// for the Mac's own sound with getDisplayMedia, and this answers. Only
// Offlane's own page, in the main window or Record Meeting's window, asking
// at a click, is given it; and only the
// sound: the picture Chromium insists on is of that page itself (nothing
// else on the screen is captured, and nothing is picked), which the page
// stops at once without keeping a frame.
//
// No Electron import, so tests load it under plain Node: index.ts passes
// in those windows' frames and this Mac's version.

import { systemAudioReason } from 'offlane-core/shared/media/recordInputs';

/** A display-media request, as much of Electron's as is checked here. */
export type DisplayRequest<F> = {
  frame: F | null;
  audioRequested: boolean;
  userGesture: boolean;
};

/** The streams to answer with, as Electron's callback takes them. */
export type SystemAudioStreams<F> = { video: F; audio: 'loopback' };

/** Whether `url` is a page under `origin`, and not one whose address only
 *  starts with the same letters. */
export function underOrigin(url: string, origin: string) {
  if (!url.startsWith(origin)) return false;
  const next = url.charAt(origin.length);
  return next === '' || next === '/' || next === '?' || next === '#';
}

/**
 * What to answer a request for the screen and its sound with: the Mac's
 * sound, with the page's own frame as the picture, or null to refuse.
 * Refused unless it comes from one of `frames` (the main frames of the
 * windows that record: the main window's page and Record Meeting's, never
 * an embedded frame or another window), at an address under `origin`, at
 * a click, asking for sound, on a Mac whose sound can be recorded.
 */
export function systemAudioAnswer<F extends { url: string }>(
  request: DisplayRequest<F>,
  context: { origin: string; frames: readonly (F | null)[]; macos: string },
): SystemAudioStreams<F> | null {
  const { frame } = request;
  if (
    !frame ||
    !context.frames.includes(frame) ||
    !underOrigin(frame.url, context.origin) ||
    !request.audioRequested ||
    !request.userGesture ||
    systemAudioReason(context.macos) !== null
  ) {
    return null;
  }
  return { video: frame, audio: 'loopback' };
}
