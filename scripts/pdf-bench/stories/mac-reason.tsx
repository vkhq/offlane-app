// A tool that uses macOS, on a Mac that can't run it: the reason, and what
// to do about it, in place of its button. window.mac answers as main would
// for the Mac each story makes up; the other mac-* stories show the rest.

import { type ComponentType, useState } from 'react';

import type { Capabilities } from '../../../src/shared/helper/protocol';
import {
  type HelperNeed,
  type MacApi,
  type MacState,
  macView,
} from '../../../src/shared/helper/reasons';
import type { Tool } from '../../../src/renderer/toolkit/types';
import Summarize from '../../../src/tools/text/summarize/page';
import { ToolStory } from './compress-tool';

/** The tool, as its manifest says (a manifest brings its banner, which
 *  the bench doesn't serve). */
const summarize = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

/** A Mac that can do everything, changed by `change`. */
export function madeUpMac(
  change: (capabilities: Capabilities) => void = () => {},
): MacState {
  const capabilities: Capabilities = {
    macos: '26.4',
    text: { available: true, languages: ['en-US', 'fr-FR', 'de-DE'] },
    subject: { available: true },
    speech: {
      available: true,
      languages: ['en-US', 'en-GB', 'fr-FR', 'de-DE', 'ja-JP'],
      installed: ['en-US'],
    },
    translation: { available: true, languages: ['en', 'fr', 'de', 'es'] },
    model: { availability: 'available', contextSize: 4096 },
  };
  change(capabilities);
  return { status: 'known', capabilities };
}

/** `tool`'s page, with `files`, on a Mac in `state`. */
export function MacStory({
  tool,
  Page,
  state,
  files = ['text-12'],
  seed,
}: {
  tool: Pick<Tool, 'id' | 'name' | 'description' | 'needs'>;
  Page: ComponentType<{ tool: Tool }>;
  state: MacState;
  files?: string[];
  /** More of the tab's state to start with. */
  seed?: Record<string, unknown>;
}) {
  useState(() => {
    // Listed, so the page counts it as ready (see the bench's build).
    const listed = ((globalThis as { benchTools?: unknown[] }).benchTools ??=
      []);
    listed.push(tool);
    const view = macView(state, [
      { id: tool.id, name: tool.name, needs: tool.needs as HelperNeed[] },
    ]);
    const mac: MacApi = {
      view: () => Promise.resolve(view),
      recheck: () => Promise.resolve(),
      openSettings: () => Promise.resolve(),
      installSpeechLanguage: () => Promise.resolve(),
      onChanged: () => () => {},
    };
    // The window's own calls a tool's canvas makes, which do nothing here.
    Object.assign(window, { mac, app: { setCanvasShown: () => {} } });
    return null;
  });
  return <ToolStory tool={tool} Page={Page} tokens={files} state={seed} />;
}

export default function MacReason() {
  return (
    <MacStory
      tool={summarize}
      Page={Summarize}
      state={madeUpMac((c) => {
        c.model.availability = 'not-enabled';
      })}
    />
  );
}
