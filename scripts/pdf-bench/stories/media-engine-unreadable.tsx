// Replace Audio on a Mac that can run macOS's engine, given an MKV video:
// macOS's engine was chosen, so its reason takes the button's place, and
// the Engine menu, open, greys it for this file with FFmpeg beside it.
// window.engines answers as main would, with the Media toolkit installed.

import { useEffect, useState } from 'react';

import {
  type EngineView,
  type EnginesApi,
  engineOffers,
} from '../../../src/shared/engines';
import type { MacState } from '../../../src/shared/helper/reasons';
import type { SavedFile } from '../../../src/shared/types';
import type { Tool } from '../../../src/renderer/toolkit/types';
import ReplaceAudio from '../../../src/tools/video/replace-audio/page';
import { MacStory, madeUpMac } from './mac-reason';

/** A saved file as a tab holds one. */
export const savedFile = (
  token: string,
  name: string,
  type: string,
): SavedFile => ({ kind: 'saved-file', token, name, size: 0, type });

/** Makes window.engines answer for `tool` with macOS's engine and FFmpeg,
 *  the Media toolkit installed, and leaves the page's asks about a file's
 *  sound waiting, as the bench can't tell. */
export function useMediaEngines(
  tool: Pick<Tool, 'id' | 'name'>,
  mac: MacState,
) {
  useState(() => {
    const view: EngineView = {
      [tool.id]: engineOffers('media', tool.name, {
        mac,
        part: () => null,
        installed: () => null,
        toolkit: () => ({ installed: 52 * 1024 * 1024, offered: null }),
      }),
    };
    const engines: EnginesApi = {
      view: () => Promise.resolve(view),
      onChanged: () => () => {},
    };
    const media = new Proxy({}, { get: () => () => new Promise(() => {}) });
    Object.assign(window, { engines, media });
    return null;
  });
}

/** Opens the menu whose title starts with `label` once the page shows it. */
export function useOpenMenu(label: string) {
  useEffect(() => {
    const timer = setInterval(() => {
      const title = document.querySelector<HTMLButtonElement>(
        `button[aria-label^="${label}:"]`,
      );
      if (!title) return;
      clearInterval(timer);
      title.click();
    }, 50);
    return () => clearInterval(timer);
  }, [label]);
}

const tool = {
  id: 'replace-audio',
  name: 'Replace Audio',
  description: 'Swap the audio track of a video.',
  needs: [],
};

export default function MediaEngineUnreadable() {
  const mac = madeUpMac();
  useMediaEngines(tool, mac);
  useOpenMenu('Engine');
  return (
    <MacStory
      tool={tool}
      Page={ReplaceAudio}
      state={mac}
      seed={{
        items: [savedFile('holiday', 'Holiday.mkv', 'video/x-matroska')],
        values: {
          engine: 'macos',
          audio: 'Song.m4a',
          loopToFill: false,
          volume: 'Same',
          keepOriginal: false,
        },
        attachments: { audio: savedFile('song', 'Song.m4a', 'audio/mp4') },
      }}
    />
  );
}
