// Transcribe on macOS's engine given an MKV, on a Mac with no Media
// toolkit: macOS can't take the sound out of Matroska, so FFmpeg must, and
// the card in place of the button offers its toolkit to install. Given an
// M4A or MP4 instead, nothing is asked for (macOS takes the sound out).

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { seedTab } from '../../../src/renderer/tabState';
import type { Tool } from '../../../src/renderer/toolkit/types';
import type { ToolkitStatus, ToolkitsApi } from '../../../src/shared/toolkits';
import Transcribe from '../../../src/tools/text/transcribe/page';
import { transcribeTool } from './engine-menu';
import { madeUpMac } from './mac-reason';
import { standIn } from './transcribe-language';

/** The Media toolkit as a new install has it: offered, not installed. */
const media: ToolkitStatus = {
  id: 'media',
  name: 'Media',
  description: 'Converts, trims and compresses video and audio.',
  contents: ['FFmpeg', 'FFprobe'],
  planned: false,
  installed: null,
  offers: [
    {
      id: 'standard',
      name: 'Standard',
      note: 'The common formats.',
      version: '7.1',
      size: 31 * 1024 * 1024,
      host: 'github.com/vkhq/offlane-toolkits',
      default: true,
    },
  ],
  updateAvailable: false,
  install: { state: 'idle' },
};

const tool = { ...transcribeTool, requires: ['media' as const] };

export default function TranscribeNeedsToolkit() {
  useState(() => {
    standIn(madeUpMac());
    const toolkits: Pick<ToolkitsApi, 'list' | 'onChanged'> = {
      list: () => Promise.resolve([media]),
      onChanged: () => () => {},
    };
    Object.assign(window, { toolkits });
    seedTab('', `/${tool.id}`, {
      items: [
        {
          kind: 'saved-file',
          token: 'lecture',
          name: 'Lecture.mkv',
          size: 48_000_000,
          type: 'video/x-matroska',
        },
      ],
      values: { engine: 'macos', language: 'en-US', format: 'SRT' },
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <div className="flex h-full">
        <Transcribe tool={tool as unknown as Tool} />
      </div>
    </MemoryRouter>
  );
}
