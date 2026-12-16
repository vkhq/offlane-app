// Settings › Launcher › Speak to Type's first rows as they render: the
// switch that turns it on, how it stands, and while it is on, its key,
// microphone and engine. Drawn to markup, as the page draws them before
// any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { EngineOffer } from 'offlane-core/shared/engines';
import type { SpeakToTypeStatus } from 'offlane-core/shared/launcher/speakToType';
import type { LauncherSettingsState } from 'offlane-core/shared/launcher/types';

const require = createRequire(import.meta.filename);

// The engines' hooks reach the tools' list, which the page's bundler
// gathers and isn't here; the rows only need the way to Settings › Engines.
const enginesPath = require.resolve('../../../renderer/toolkit/engines');
const engines = new Module(enginesPath);
engines.filename = enginesPath;
engines.loaded = true;
engines.exports = { manageEngines: () => {}, useAreaOffers: () => null };
require.cache[enginesPath] = engines;

const { SpeakToTypeRows } =
  require('../../../renderer/components/LauncherSpeakSettings') as typeof import('../../../renderer/components/LauncherSpeakSettings');
const { LauncherSpeakHistory } =
  require('../../../renderer/components/LauncherSpeakHistory') as typeof import('../../../renderer/components/LauncherSpeakHistory');

const ready: SpeakToTypeStatus = {
  available: true,
  key: 'Alt+Space',
  keyLabel: '⌥Space',
  missing: [],
  engine: 'macOS',
};

const offers: EngineOffer[] = [
  {
    id: 'macos',
    kind: 'macos',
    area: 'speech',
    name: 'macOS',
    ready: true,
    reason: null,
    download: null,
    onDisk: null,
  },
];

/** The rows for settings as given, the rest as they start. */
function draw(
  over: Partial<LauncherSettingsState> = {},
  status: Partial<SpeakToTypeStatus> = {},
): string {
  const state = {
    enabled: true,
    speakToType: false,
    speakToTypeKey: null,
    speakToTypeMicrophone: null,
    speakToTypeEngine: null,
    speakToTypeStatus: { ...ready, ...status },
    ...over,
  } as LauncherSettingsState;
  return renderToStaticMarkup(
    createElement(SpeakToTypeRows, {
      state,
      save: () => {},
      offers,
      onError: () => {},
    }),
  );
}

/** The switch's markup: its button and whether it is on. */
const switchOf = (html: string) =>
  /<button[^>]*role="switch"[^>]*aria-label="Enable Speak to Type"[^>]*>/.exec(
    html,
  )?.[0] ?? '';

describe('Speak to Type’s switch', () => {
  test('it can be turned on, and starts off with nothing else shown', () => {
    const html = draw();
    assert.match(switchOf(html), /aria-checked="false"/);
    assert.match(html, /Enable Speak to Type/);
    assert.doesNotMatch(html, /Speak to Type key/);
    assert.doesNotMatch(html, /Speak to Type microphone/);
    assert.doesNotMatch(html, /Speak to Type engine/);
  });

  test('on, its key, microphone and engine are offered', () => {
    const html = draw({ speakToType: true });
    assert.match(switchOf(html), /aria-checked="true"/);
    assert.match(html, /aria-label="Speak to Type key: ⌥Space"/);
    assert.match(html, /aria-label="Speak to Type microphone"/);
    assert.match(html, /<option value=""[^>]*>Mac’s Default<\/option>/);
    assert.match(html, /aria-label="Speak to Type engine"/);
    assert.match(html, /<option value="macos">macOS<\/option>/);
    assert.match(html, /Words are written by macOS\./);
    // The key it starts with can't be put back to.
    assert.doesNotMatch(html, /Use Default/);
  });

  test('a key chosen can be put back to the one it starts with', () => {
    const html = draw({ speakToType: true, speakToTypeKey: 'Control+D' });
    assert.match(html, /Use Default/);
  });

  test('a microphone and engine chosen are shown even when missing', () => {
    const html = draw({
      speakToType: true,
      speakToTypeMicrophone: 'usb-2',
      speakToTypeEngine: 'whisper-small',
    });
    // What is plugged in isn't known until the core lists it, after the
    // first drawing, so the microphone isn't said to be missing yet.
    assert.match(
      html,
      /<option value="usb-2"[^>]*>Chosen Microphone<\/option>/,
    );
    assert.match(html, /Chosen Engine \(Not Downloaded\)/);
  });

  test('on, what stands in its way is said, and Engines offered for an engine', () => {
    assert.match(
      draw({ speakToType: true }, { missing: ['microphone'] }),
      /text-red-600">Allow Offlane in System Settings › Privacy &amp; Security › Microphone\./,
    );
    const none = draw({ speakToType: true }, { engine: null });
    assert.match(none, /No speech engine\./);
    assert.match(none, />Open Engines</);
    // Off, nothing is asked of the person.
    assert.doesNotMatch(draw({}, { engine: null }), /Open Engines/);
  });

  test('the switch is drawn before the words spoken are known', () => {
    // The section as first drawn, before its effects ask for the words
    // spoken: they may be slow to come, or not come at all, and the switch
    // is the only way to turn Speak to Type on.
    const pending = () => new Promise<never>(() => {});
    const page = globalThis as { window?: unknown };
    const before = page.window;
    page.window = {
      speakHistory: {
        history: pending,
        remove: pending,
        clearHistory: pending,
        stats: pending,
        clearStats: pending,
      },
    };
    try {
      const state = {
        speakToType: false,
        speakToTypeKey: null,
        speakToTypeMicrophone: null,
        speakToTypeEngine: null,
        speakToTypeHistory: true,
        speakToTypeSounds: true,
        speakToTypeStatus: ready,
      } as unknown as LauncherSettingsState;
      const html = renderToStaticMarkup(
        createElement(LauncherSpeakHistory, { state, save: () => {} }),
      );
      assert.match(switchOf(html), /aria-checked="false"/);
      assert.doesNotMatch(html, /Words Spoken/);
    } finally {
      page.window = before;
    }
  });

  test('on with the launcher off, it says to turn the launcher on, and offers no engine', () => {
    const html = draw({ speakToType: true, enabled: false }, { engine: null });
    // In the warning amber, not the error red: nothing is broken.
    assert.match(html, /text-amber-700">Turn on the launcher to use it\.</);
    assert.doesNotMatch(html, /text-red-600/);
    assert.doesNotMatch(html, /Words are written by/);
    assert.doesNotMatch(html, /Open Engines/);
    // Its key, microphone and engine can still be set meanwhile.
    assert.match(html, /aria-label="Speak to Type key: ⌥Space"/);
  });

  test('the Engine row’s long line is kept clear of its menu', () => {
    assert.match(
      draw({ speakToType: true }),
      /<span class="block pr-8">What writes the words\./,
    );
  });

  test('the Key row says how the key is used until a key is refused', () => {
    const html = draw({ speakToType: true });
    assert.match(html, /Hold it and speak, or tap it to start/);
    assert.doesNotMatch(html, /role="alert"/);
  });
});
