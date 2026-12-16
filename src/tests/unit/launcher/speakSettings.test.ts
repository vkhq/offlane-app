import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { EngineOffer } from 'offlane-core/shared/engines';
import type { SpeakToTypeStatus } from 'offlane-core/shared/launcher/speakToType';
import {
  AUTOMATIC_ENGINE,
  DEFAULT_MICROPHONE,
  engineChoices,
  engineSetting,
  keyErrorText,
  keyNote,
  LAUNCHER_OFF_NOTE,
  microphoneChoices,
  microphoneSetting,
  speakDetail,
  speakKeyLabel,
  speakKeyOf,
  speakNote,
} from '../../../shared/launcher/speakSettings';

const offer = (over: Partial<EngineOffer>): EngineOffer => ({
  id: 'macos',
  kind: 'macos',
  area: 'speech',
  name: 'macOS',
  ready: true,
  reason: null,
  download: null,
  onDisk: null,
  ...over,
});

const status = (over: Partial<SpeakToTypeStatus> = {}): SpeakToTypeStatus => ({
  available: true,
  key: 'Alt+Space',
  keyLabel: '⌥Space',
  missing: [],
  engine: 'macOS',
  ...over,
});

describe('the key', () => {
  test('a key a Mac has is kept as pressed', () => {
    assert.equal(speakKeyOf('Alt+Space'), 'Alt+Space');
    assert.equal(speakKeyOf('Control+Shift+D'), 'Control+Shift+D');
    assert.equal(speakKeyOf('F5'), 'F5');
  });

  test('one it can’t listen for, or none, is left unset', () => {
    for (const key of [null, '', 'Alt+F24', 'Space', 'Shift+A', 'Alt+Nope']) {
      assert.equal(speakKeyOf(key), null, String(key));
    }
  });

  test('its button names the key for VoiceOver', () => {
    assert.equal(speakKeyLabel(status()), 'Speak to Type key: ⌥Space');
  });
});

describe('the microphone menu', () => {
  const listed = [
    { uid: 'BuiltInMicrophoneDevice', name: 'MacBook Pro Microphone' },
    { uid: 'usb-1', name: 'Desk Mic' },
  ];

  test('the Mac’s default comes first, then each listed, by uid', () => {
    assert.deepEqual(microphoneChoices(listed, null), [
      { value: '', label: DEFAULT_MICROPHONE },
      { value: 'BuiltInMicrophoneDevice', label: 'MacBook Pro Microphone' },
      { value: 'usb-1', label: 'Desk Mic' },
    ]);
  });

  test('one chosen that isn’t plugged in stays, said to be missing', () => {
    assert.deepEqual(microphoneChoices(listed, 'usb-2').at(-1), {
      value: 'usb-2',
      label: 'Chosen Microphone (Not Connected)',
    });
    // One plugged in isn't listed twice.
    assert.equal(microphoneChoices(listed, 'usb-1').length, 3);
  });

  test('while what is plugged in isn’t known, the one chosen isn’t said to be missing', () => {
    assert.deepEqual(microphoneChoices(null, 'usb-2'), [
      { value: '', label: DEFAULT_MICROPHONE },
      { value: 'usb-2', label: 'Chosen Microphone' },
    ]);
  });

  test('a uid that can’t be one, or comes twice, is left out; a blank name is named', () => {
    const choices = microphoneChoices(
      [
        { uid: '', name: 'Empty' },
        { uid: 'a\u0000b', name: 'Control' },
        { uid: 'x'.repeat(513), name: 'Long' },
        { uid: 'usb-1', name: '  ' },
        { uid: 'usb-1', name: 'Again' },
      ],
      null,
    );
    assert.deepEqual(choices, [
      { value: '', label: DEFAULT_MICROPHONE },
      { value: 'usb-1', label: 'Unnamed Microphone' },
    ]);
  });

  test('the default is saved as null, any other by its uid', () => {
    assert.equal(microphoneSetting(''), null);
    assert.equal(microphoneSetting('usb-1'), 'usb-1');
  });
});

describe('the engine menu', () => {
  const offers = [
    offer({}),
    offer({ id: 'whisper-base', kind: 'download', name: 'Whisper Base' }),
    offer({
      id: 'whisper-small',
      kind: 'download',
      name: 'Whisper Small',
      ready: false,
    }),
    offer({ id: 'tesseract', area: 'text', name: 'Tesseract' }),
  ];

  test('Automatic first, then each speech engine that can run now', () => {
    assert.deepEqual(engineChoices(offers, null), [
      { value: '', label: AUTOMATIC_ENGINE },
      { value: 'macos', label: 'macOS' },
      { value: 'whisper-base', label: 'Whisper Base' },
    ]);
  });

  test('one chosen that can’t run stays, said to be missing', () => {
    assert.deepEqual(engineChoices(offers, 'whisper-small').at(-1), {
      value: 'whisper-small',
      label: 'Whisper Small (Not Downloaded)',
    });
    assert.deepEqual(engineChoices([], 'whisper-small').at(-1), {
      value: 'whisper-small',
      label: 'Chosen Engine (Not Downloaded)',
    });
    assert.equal(engineChoices(offers, 'whisper-base').length, 3);
  });

  test('while the engines aren’t known, the one chosen isn’t said to be missing', () => {
    assert.deepEqual(engineChoices(null, 'whisper-small'), [
      { value: '', label: AUTOMATIC_ENGINE },
      { value: 'whisper-small', label: 'Chosen Engine' },
    ]);
  });

  test('Automatic is saved as null, any other by its id', () => {
    assert.equal(engineSetting(''), null);
    assert.equal(engineSetting('whisper-base'), 'whisper-base');
  });
});

describe('how it stands', () => {
  test('beside the heading: the key while on, what it does while off', () => {
    assert.equal(
      speakDetail(true, status(), true),
      'Hold ⌥Space in any app and speak',
    );
    assert.equal(
      speakDetail(false, status(), true),
      'Type by speaking, in any app',
    );
  });

  test('off, the switch says what it does, whatever stands in its way', () => {
    const note = speakNote(
      false,
      status({ available: false, engine: null }),
      true,
    );
    assert.equal(note.tone, 'note');
    assert.match(note.text, /^Hold a key in any app, speak/);
  });

  test('on and ready, it names the engine', () => {
    assert.deepEqual(
      speakNote(true, status({ engine: 'Whisper Base' }), true),
      {
        text: 'Words are written by Whisper Base.',
        tone: 'note',
      },
    );
  });

  test('on, the first thing in its way is said, as an error', () => {
    assert.deepEqual(speakNote(true, status({ available: false }), true), {
      text: 'This Mac can’t hear the microphone for Offlane.',
      tone: 'error',
    });
    assert.deepEqual(
      speakNote(true, status({ missing: ['microphone'], engine: null }), true),
      {
        text: 'Allow Offlane in System Settings › Privacy & Security › Microphone.',
        tone: 'error',
      },
    );
    assert.equal(
      speakNote(
        true,
        status({
          missing: ['input-monitoring', 'accessibility', 'microphone'],
        }),
        true,
      ).text,
      'Allow Offlane in System Settings › Privacy & Security › Input Monitoring, Accessibility and Microphone.',
    );
    assert.equal(
      speakNote(
        true,
        status({ missing: ['input-monitoring', 'accessibility'] }),
        true,
      ).text,
      'Allow Offlane in System Settings › Privacy & Security › Input Monitoring and Accessibility.',
    );
    const problem = '⌥Space opens the launcher. Choose another key.';
    assert.deepEqual(speakNote(true, status({ problem, engine: null }), true), {
      text: problem,
      tone: 'error',
    });
    assert.deepEqual(speakNote(true, status({ engine: null }), true), {
      text: 'No speech engine. Download Whisper in Settings › Engines.',
      tone: 'error',
      engines: true,
    });
  });

  test('on with the launcher off, that comes first, as a warning: the core listens only while it is on', () => {
    for (const over of [
      {},
      { engine: null },
      { available: false },
      { missing: ['microphone' as const] },
      { problem: 'That key is used by another feature.' },
    ]) {
      assert.deepEqual(
        speakNote(true, status(over), false),
        // A warning, not an error: the launcher was turned off on purpose,
        // and nothing needs mending.
        { text: LAUNCHER_OFF_NOTE, tone: 'warning' },
        JSON.stringify(over),
      );
    }
    assert.equal(LAUNCHER_OFF_NOTE, 'Turn on the launcher to use it.');
    assert.equal(
      speakDetail(true, status(), false),
      'Off while the launcher is off',
    );
    // Off, the launcher's state changes nothing it says.
    assert.deepEqual(
      speakNote(false, status(), false),
      speakNote(false, status(), true),
    );
    assert.equal(
      speakDetail(false, status(), false),
      'Type by speaking, in any app',
    );
  });
});

describe('the Key row', () => {
  test('while a key is pressed, what to press', () => {
    assert.deepEqual(keyNote(true, 'That key opens the launcher.'), {
      text: 'Press the new shortcut, with ⌘, ⌃ or ⌥. Esc cancels.',
      warning: false,
    });
  });

  test('why the last key wasn’t kept is said there, as a warning', () => {
    assert.deepEqual(keyNote(false, 'That key opens the launcher.'), {
      text: 'That key opens the launcher.',
      warning: true,
    });
    assert.equal(keyNote(false, '').warning, false);
    assert.match(keyNote(false, '').text, /^Hold it and speak/);
  });

  test('an error ends with a full stop, once', () => {
    assert.equal(
      keyErrorText(new Error('That key opens the launcher')),
      'That key opens the launcher.',
    );
    assert.equal(
      keyErrorText(new Error('That key can’t be used for Speak to Type ')),
      'That key can’t be used for Speak to Type.',
    );
    assert.equal(keyErrorText('Choose another key.'), 'Choose another key.');
    assert.equal(keyErrorText(new Error('')), 'That key couldn’t be set.');
  });
});
