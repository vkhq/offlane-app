// Settings › Engines on a Mac with Apple Intelligence off: macOS's row says
// so, with the pane to open; Whisper has Small, Tesseract English and
// French, Mozilla's engine two directions; the others are offered. The
// Media toolkit is installed. window.engineDownloads answers as main would.

import { useEffect, useState } from 'react';

import type { ToolkitStatus, ToolkitsApi } from 'offlane-core/shared/toolkits';
import { SettingsModal } from '../../../src/renderer/components/SettingsModal';
import { DownloadSheetHost } from '../../../src/renderer/engines/DownloadSheet';
import { LanguageSheetHost } from '../../../src/renderer/engines/LanguageSheet';
import { openSettings } from '../../../src/renderer/settingsModal';
import { fakeEngineWindow } from './download-sheet';
import { madeUpMac } from './mac-reason';

const media: ToolkitStatus = {
  id: 'media',
  name: 'Media',
  description: 'Converts, trims and records video and sound.',
  contents: ['FFmpeg', 'FFprobe'],
  planned: false,
  installed: {
    variant: 'standard',
    version: '8.0',
    size: 82 * 1024 * 1024,
    source: 'user',
  },
  offers: [],
  updateAvailable: false,
  install: { state: 'idle' },
};

export default function EnginesSettingsStory() {
  useState(() => {
    fakeEngineWindow({
      tool: { id: 'summarize', name: 'Summarize' },
      area: 'model',
      state: madeUpMac((c) => {
        c.model.availability = 'not-enabled';
      }),
      installed: [
        'whisper-cpp',
        'whisper-small',
        'tesseract',
        'tessdata-fast-eng',
        'tessdata-fast-fra',
        'translation-engine',
        'translation-en-fr',
        'translation-fr-en',
      ],
    });
    const toolkits: Partial<ToolkitsApi> = {
      list: () => Promise.resolve([media]),
      onChanged: () => () => {},
    };
    Object.assign(window, {
      toolkits,
      mac: { openSettings: () => Promise.resolve() },
    });
    return null;
  });
  useEffect(() => openSettings('engines'), []);
  return (
    <>
      <SettingsModal />
      <LanguageSheetHost />
      <DownloadSheetHost />
    </>
  );
}
