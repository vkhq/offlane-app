// Why a tool can't run on a Mac, worked out from what the Mac says it can
// do: every reason a page can show, from crafted answers, and the lists of
// languages the options offer.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Capabilities } from 'offlane-core/shared/helper/protocol';
import {
  ACTION_TITLES,
  CHECKING,
  firstChoice,
  type HelperNeed,
  isSettingsAction,
  languageLabel,
  macChoices,
  type MacState,
  macView,
  olderThan,
  orderChoices,
  speechLanguageReason,
  toolReason,
  translationLanguageReason,
} from 'offlane-core/shared/helper/reasons';
import { heldBy } from '../../renderer/toolkit/readiness';

/** A Mac that can do everything, changed by `change`. */
function mac(change: (capabilities: Capabilities) => void = () => {}) {
  const capabilities: Capabilities = {
    macos: '27.0.1',
    text: { available: true, languages: ['en-US', 'fr-FR', 'de-DE'] },
    subject: { available: true },
    speech: {
      available: true,
      languages: ['en-US', 'en-GB', 'fr-FR'],
      installed: ['en-US'],
    },
    translation: { available: true, languages: ['en', 'fr', 'de'] },
    model: { availability: 'available', contextSize: 4096 },
  };
  change(capabilities);
  return { status: 'known', capabilities } satisfies MacState;
}

const old = (macos: string) =>
  mac((c) => {
    c.macos = macos;
    c.subject.available = false;
    c.speech.available = false;
    c.translation.available = false;
    c.model.availability = 'unsupported-os';
  });

describe('why a tool can’t run on this Mac', () => {
  test('nothing stops one this Mac can run, or one that needs nothing', () => {
    for (const need of ['text', 'subject', 'speech', 'translation', 'model']) {
      assert.equal(toolReason('Tool', [need as HelperNeed], mac()), null);
    }
    assert.equal(toolReason('Trim Video', [], { status: 'checking' }), null);
    assert.equal(toolReason('Trim Video', [], { status: 'unknown' }), null);
  });

  test('a macOS too old says which it needs and which it has', () => {
    assert.deepEqual(toolReason('Transcribe', ['speech'], old('15.5')), {
      code: 'macos-too-old',
      words: 'Transcribe needs macOS 26 or later. This Mac has macOS 15.5.',
      action: 'software-update',
    });
    assert.equal(
      toolReason('Translate', ['translation'], old('26.3'))?.words,
      'Translate needs macOS 26.4 or later. This Mac has macOS 26.3.',
    );
    assert.equal(
      toolReason('Remove Background', ['subject'], old('13.6.1'))?.words,
      'Remove Background needs macOS 14 or later. This Mac has macOS 13.6.1.',
    );
    assert.equal(
      toolReason('Summarize', ['model'], old('15.5'))?.code,
      'macos-too-old',
    );
  });

  test('Apple Intelligence turned off, not this Mac, or getting ready', () => {
    const model = (availability: Capabilities['model']['availability']) =>
      toolReason(
        'Summarize',
        ['model'],
        mac((c) => {
          c.model.availability = availability;
        }),
      );
    assert.deepEqual(model('not-enabled'), {
      code: 'not-enabled',
      words: 'Summarize uses Apple Intelligence, which is turned off.',
      action: 'intelligence-settings',
    });
    assert.deepEqual(model('not-eligible'), {
      code: 'not-eligible',
      words: 'Summarize needs a Mac with Apple silicon.',
      action: null,
    });
    assert.deepEqual(model('not-ready'), {
      code: 'model-not-ready',
      words:
        'Apple Intelligence is still getting ready on this Mac. Try again in a few minutes.',
      action: 'try-again',
    });
  });

  test('missing on a Mac new enough is said without a version', () => {
    const reason = toolReason(
      'Remove Background',
      ['subject'],
      mac((c) => {
        c.subject.available = false;
      }),
    );
    assert.equal(reason?.code, 'unavailable');
    assert.equal(reason?.action, null);
    assert.doesNotMatch(reason?.words ?? '', /\d/);
    // Nor is a version the Mac gave oddly, or a list with no language.
    assert.equal(
      toolReason(
        'Transcribe',
        ['speech'],
        mac((c) => {
          c.macos = '';
          c.speech.available = false;
        }),
      )?.code,
      'unavailable',
    );
    assert.equal(
      toolReason(
        'Extract Text',
        ['text'],
        mac((c) => {
          c.text.languages = [];
        }),
      )?.code,
      'unavailable',
    );
  });

  test('the first need that fails is the one said', () => {
    const state = mac((c) => {
      c.speech.available = false;
      c.model.availability = 'not-enabled';
      c.macos = '25.1';
    });
    assert.equal(
      toolReason('Both', ['speech', 'model'], state)?.code,
      'macos-too-old',
    );
    assert.equal(
      toolReason('Both', ['model', 'speech'], state)?.code,
      'not-enabled',
    );
  });

  test('while being asked it says so; unasked, it offers to ask again', () => {
    assert.deepEqual(
      toolReason('Summarize', ['model'], { status: 'checking' }),
      {
        code: 'checking',
        words: CHECKING,
        action: null,
      },
    );
    const unknown = toolReason('Summarize', ['model'], { status: 'unknown' });
    assert.equal(unknown?.code, 'unknown');
    assert.equal(unknown?.action, 'try-again');
    assert.match(unknown?.words ?? '', /Summarize/);
  });

  test('a speech language not downloaded, or not known', () => {
    const speech = mac().capabilities.speech;
    assert.equal(speechLanguageReason('en-US', speech), null);
    assert.equal(speechLanguageReason('EN-us', speech), null);
    assert.deepEqual(speechLanguageReason('fr-FR', speech), {
      code: 'language-missing',
      words:
        'French (France) speech isn’t on this Mac yet. Download it from Apple (about 200 MB). Nothing of yours is sent.',
      action: 'download-language',
    });
    assert.equal(
      speechLanguageReason('tlh', speech)?.code,
      'language-unsupported',
    );
  });

  test('a translation language opens the settings that add it', () => {
    assert.deepEqual(translationLanguageReason('fr'), {
      code: 'translation-language-missing',
      words:
        'Add French in System Settings › General › Language & Region › Translation Languages.',
      action: 'translation-settings',
    });
  });

  test('every action has a title, and only settings are opened by main', () => {
    for (const title of Object.values(ACTION_TITLES)) assert.ok(title);
    assert.ok(isSettingsAction('software-update'));
    assert.ok(isSettingsAction('intelligence-settings'));
    assert.ok(isSettingsAction('translation-settings'));
    for (const other of [
      'try-again',
      'download-language',
      'x-apple.systempreferences:com.apple.Software-Update-Settings.extension',
      'https://example.com',
      '',
      null,
      {},
    ]) {
      assert.equal(isSettingsAction(other), false);
    }
  });

  test('versions compare by number, and say nothing of a non-version', () => {
    assert.equal(olderThan('15.5', '26'), true);
    assert.equal(olderThan('26.3.9', '26.4'), true);
    assert.equal(olderThan('26.4', '26.4'), false);
    assert.equal(olderThan('26.4.1', '26.4'), false);
    assert.equal(olderThan('100', '26'), false);
    assert.equal(olderThan('26 beta', '26'), null);
    assert.equal(olderThan('', '26'), null);
  });
});

describe('what a page is told', () => {
  const tools = [
    { id: 'summarize', name: 'Summarize', needs: ['model'] as HelperNeed[] },
    { id: 'transcribe', name: 'Transcribe', needs: ['speech'] as HelperNeed[] },
  ];

  test('reasons only for tools that can’t run, and no raw answer', () => {
    const view = macView(
      mac((c) => {
        c.model.availability = 'not-enabled';
      }),
      tools,
    );
    assert.deepEqual(Object.keys(view.reasons), ['summarize']);
    assert.equal(view.status, 'known');
    assert.deepEqual(view.speechInstalled, ['en-US']);
    assert.equal('capabilities' in view, false);
    assert.doesNotMatch(JSON.stringify(view), /27\.0\.1|4096/);
  });

  test('while checking or unknown, every tool that needs macOS is held', () => {
    for (const status of ['checking', 'unknown'] as const) {
      const view = macView({ status }, tools);
      assert.deepEqual(Object.keys(view.reasons), ['summarize', 'transcribe']);
      assert.deepEqual(view.choices, {});
      assert.deepEqual(view.speechInstalled, []);
    }
  });

  test('lists only for what the Mac can do', () => {
    assert.deepEqual(macChoices({ status: 'unknown' }), {});
    const choices = macChoices(
      mac((c) => {
        c.translation.available = false;
      }),
    );
    assert.deepEqual(choices['text-languages'], ['en-US', 'fr-FR', 'de-DE']);
    assert.deepEqual(choices['translation-languages'], []);
  });

  test('a page held for coming soon is never held for the Mac', () => {
    const reason = toolReason('Summarize', ['model'], { status: 'unknown' });
    assert.equal(heldBy('Summarize', true, reason)?.kind, 'soon');
    assert.deepEqual(heldBy('Summarize', false, reason), {
      kind: 'mac',
      reason,
    });
    assert.equal(heldBy('Summarize', false, null), null);
  });
});

describe('the languages an option offers', () => {
  test('named as the app’s words name them', () => {
    assert.equal(languageLabel('fr'), 'French');
    assert.equal(languageLabel('en-US'), 'English (US)');
    assert.equal(languageLabel('not a code!'), 'not a code!');
  });

  test('the person’s own first: exactly, then the same language, else the first', () => {
    const list = ['de-DE', 'en-GB', 'en-US', 'fr-FR'];
    assert.equal(firstChoice(list, ['en-US', 'fr']), 'en-US');
    assert.equal(firstChoice(list, ['fr-CA', 'en-US']), 'en-US');
    assert.equal(firstChoice(list, ['fr-CA']), 'fr-FR');
    assert.equal(firstChoice(list, ['ja']), 'de-DE');
    assert.equal(firstChoice([], ['en']), null);
  });

  test('listed with the person’s own first, then by name', () => {
    assert.deepEqual(
      orderChoices(['de', 'fr', 'en-GB', 'ar', 'en-US', 'fr'], ['fr-CA', 'en']),
      ['fr', 'en-GB', 'en-US', 'ar', 'de'],
    );
  });
});
