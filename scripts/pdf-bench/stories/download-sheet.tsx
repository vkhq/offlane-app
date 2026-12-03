// The download sheet for Whisper Small, over Transcribe's page, on a Mac
// with nothing downloaded: whisper.cpp and the model, their licences, who
// made them, sizes and the total. The parts are those the app publishes;
// window.engineDownloads answers as main would. The other download-sheet-*
// stories show each engine, and a disk without room.

import { type ComponentType, useEffect, useState } from 'react';

import {
  type EngineDownloadsApi,
  type EngineDownloadsView,
  type EngineSheet,
  engineFamilies,
  partsEngine,
  partsToFetch,
} from '../../../src/shared/engineDownloads';
import {
  engineLanguages,
  languageEngine,
  languageParts,
} from '../../../src/shared/engineLanguages';
import {
  type EngineArea,
  type EngineView,
  type EnginesApi,
  engineOffers,
} from '../../../src/shared/engines';
import { tesseractChoices } from '../../../src/shared/text/tesseract';
import {
  languagesOf,
  partDirection,
} from '../../../src/shared/text/translationRoutes';
import type { MacState } from '../../../src/shared/helper/reasons';
import { DownloadSheetHost } from '../../../src/renderer/engines/DownloadSheet';
import { LanguageSheetHost } from '../../../src/renderer/engines/LanguageSheet';
import {
  openDownloadSheet,
  openLanguageSheet,
} from '../../../src/renderer/engines/downloads';
import type { Tool } from '../../../src/renderer/toolkit/types';
import {
  RELEASES_HOST,
  SPARE_BYTES,
  downloadPart,
  partFor,
} from '../../../src/main/toolkits/parts';
import { publishedParts } from '../../../src/main/toolkits/publishedParts';
import Transcribe from '../../../src/tools/text/transcribe/page';
import { transcribeTool } from './engine-menu';
import { MacStory, madeUpMac } from './mac-reason';

/** A part as published for an Apple silicon Mac. */
const published = (id: string) => {
  const found = publishedParts.find((part) => part.id === id);
  return found && partFor(found, 'mac-arm64') ? downloadPart(found) : null;
};

/** What a made-up Mac with `installed` parts, `free` bytes on its disk
 *  and `going` downloads would be told: by `window.engines` and
 *  `window.engineDownloads`. */
export function fakeEngineWindow({
  tool,
  area,
  state,
  installed,
  free = 200 * 1024 ** 3,
  going = {},
}: {
  tool: Pick<Tool, 'id' | 'name'>;
  area: EngineArea;
  state: MacState;
  installed: string[];
  free?: number;
  going?: EngineDownloadsView['downloads'];
}) {
  const size = (id: string) => published(id)?.bytes ?? 0;
  const has = (id: string) => installed.includes(id);
  // Tesseract's and Mozilla's languages, from the files installed.
  const tessdata = installed.flatMap((id) => {
    const found = /^tessdata-(?:fast|best)-(.+)$/.exec(id);
    return found ? [found[1]] : [];
  });
  const directions = installed.flatMap((id) => {
    const found = partDirection(id);
    return found ? [found] : [];
  });
  const offers = engineOffers(area, tool.name, {
    mac: state,
    part: published,
    installed: (id) => (has(id) ? size(id) : null),
    toolkit: () => null,
    languages: (id) =>
      id === 'tesseract'
        ? tesseractChoices(tessdata)
        : id === 'mozilla-translation'
          ? languagesOf(directions)
          : null,
  });
  const view: EngineView = { [tool.id]: offers };
  const engines: EnginesApi = {
    view: () => Promise.resolve(view),
    onChanged: () => () => {},
  };
  const downloads: EngineDownloadsView = {
    macos: {
      tools: [
        'Remove Background',
        'Extract Text',
        'Transcribe',
        'Translate',
        'Summarize',
        'Replace Audio',
        'Burn In Subtitles',
      ],
      blocked: offers.flatMap((offer) =>
        offer.kind === 'macos' && offer.reason
          ? [{ tool: tool.name, area, reason: offer.reason }]
          : [],
      ),
    },
    families: engineFamilies({
      catalog: publishedParts,
      part: published,
      installed: (id) =>
        installed.includes(id)
          ? {
              version: published(id)?.version ?? '',
              bytes: size(id),
              update: false,
            }
          : null,
      progress: (id) => ({
        bytes: size(id),
        installed: installed.includes(id),
        busy: false,
        state: { state: 'idle' },
      }),
      tools: (one) =>
        ({
          media: ['Replace Audio', 'Burn In Subtitles', 'Record Audio'],
          subject: ['Remove Background'],
          text: ['Extract Text'],
          speech: ['Transcribe', 'Burn In Subtitles'],
          translation: ['Translate'],
          model: ['Summarize'],
        })[one],
    }),
    downloads: going,
  };
  const engineDownloads: EngineDownloadsApi = {
    view: () => Promise.resolve(downloads),
    languages: (listArea, id) => {
      const engine = languageEngine(listArea, id)!;
      return Promise.resolve({
        engine: { id: engine.id, area: engine.area, name: engine.name },
        languages: engineLanguages(
          engine.id,
          publishedParts.map((part) => part.id),
          published,
          has,
        ),
      });
    },
    sheet: (sheetArea, id, language): Promise<EngineSheet> => {
      const engine = partsEngine(sheetArea, id)!;
      const own =
        language === undefined
          ? []
          : (languageParts(engine.id, language, (one) => !!published(one)) ??
            []);
      const parts =
        partsToFetch(
          { parts: [...new Set([...engine.parts, ...own])] },
          has,
          published,
        ) ?? [];
      const bytes = parts.reduce((sum, part) => sum + part.bytes, 0);
      return Promise.resolve({
        engine: { id: engine.id, area: engine.area, name: engine.name },
        ...(language !== undefined && { language }),
        parts,
        bytes,
        host: RELEASES_HOST,
        // As main counts it, near enough: the download, and a gigabyte.
        space: { needed: bytes * 1.2 + SPARE_BYTES, free },
        busy: false,
      });
    },
    // The bench downloads nothing: a press is left waiting.
    start: () => new Promise(() => {}),
    cancel: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    update: () => Promise.resolve(),
    onChanged: () => () => {},
  };
  // A media page asks about its file's sound, which the bench can't tell.
  const media = new Proxy({}, { get: () => () => new Promise(() => {}) });
  Object.assign(window, { engines, engineDownloads, media });
}

/** `tool`'s page with the sheet for engine `id` open over it: for its
 *  `language`, if given, or its language sheet (`languages`). */
export function SheetStory({
  tool,
  Page,
  area,
  id,
  language,
  languages = false,
  state = madeUpMac(),
  installed = [],
  free,
  files,
}: {
  tool: Pick<Tool, 'id' | 'name' | 'description' | 'needs'>;
  Page: ComponentType<{ tool: Tool }>;
  area: EngineArea;
  id: string;
  language?: string;
  languages?: boolean;
  state?: MacState;
  installed?: string[];
  free?: number;
  /** The files on the page under it (see MacStory). */
  files?: string[];
}) {
  useState(() => {
    fakeEngineWindow({ tool, area, state, installed, free });
    return null;
  });
  useEffect(() => {
    if (languages) openLanguageSheet({ area, id, toolId: tool.id });
    else {
      void openDownloadSheet({
        area,
        id,
        ...(language !== undefined && { language }),
        toolId: tool.id,
      });
    }
  }, [area, id, language, languages, tool.id]);
  return (
    <>
      <MacStory tool={tool} Page={Page} state={state} files={files} />
      <LanguageSheetHost />
      <DownloadSheetHost />
    </>
  );
}

export default function DownloadSheetStory() {
  return (
    <SheetStory
      tool={transcribeTool}
      Page={Transcribe}
      area="speech"
      id="whisper-small"
    />
  );
}
