// Record Audio's Input: what each choice records from, when the Mac's own
// sound can be had, and main's answer to a page asking for it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  RECORD_INPUTS,
  SYSTEM_AUDIO_NOT_YET,
  recordSources,
  systemAudioReason,
} from 'offlane-core/shared/media/recordInputs';
import {
  type DisplayRequest,
  systemAudioAnswer,
  underOrigin,
} from '../../main/media/systemAudio';
import {
  inBar,
  parseValues,
  summarizeOptions,
} from 'offlane-core/shared/tools';
import { options } from 'offlane-core/tools/audio/record-audio/options';

describe('Record Audio: Input', () => {
  test('each choice records from what it says', () => {
    assert.deepEqual(RECORD_INPUTS, ['Microphone', 'System Audio', 'Both']);
    assert.deepEqual(recordSources('Microphone'), {
      microphone: true,
      system: false,
    });
    assert.deepEqual(recordSources('System Audio'), {
      microphone: false,
      system: true,
    });
    assert.deepEqual(recordSources('Both'), { microphone: true, system: true });
  });

  test('anything else records the microphone only', () => {
    for (const odd of ['Default Microphone', '', 'both', 7, null, undefined]) {
      assert.deepEqual(recordSources(odd), {
        microphone: true,
        system: false,
      });
    }
  });

  test('the Mac’s sound needs macOS 13, said with this Mac’s version', () => {
    assert.equal(
      systemAudioReason('12.7.6'),
      'Recording the Mac’s own sound needs macOS 13 or later. This Mac has macOS 12.7.6.',
    );
    for (const able of ['13.0', '13', '14.2.1', '15.5', '26.1', '27.0.1']) {
      assert.equal(systemAudioReason(able), null, able);
    }
  });

  test('a version that can’t be read doesn’t hold the choice back', () => {
    for (const odd of ['', 'unknown', '.5', 'x13']) {
      assert.equal(systemAudioReason(odd), null, odd);
    }
  });

  test('where it was found not to work, every Mac is told so', () => {
    assert.equal(systemAudioReason('27.0.1', false), SYSTEM_AUDIO_NOT_YET);
    assert.equal(systemAudioReason('12.0', false), SYSTEM_AUDIO_NOT_YET);
  });

  test('Input is set on the recorder, not the bar, and in the summary', () => {
    const values = parseValues(options, { input: 'Both', format: 'WAV' });
    assert.equal(values.input, 'Both');
    assert.equal(inBar(options, 'input', values), false);
    assert.equal(inBar(options, 'format', values), true);
    assert.deepEqual(summarizeOptions(options, values), ['Both', 'WAV']);
  });

  test('an Input from before, or forged, is the microphone', () => {
    for (const input of ['Default Microphone', 'Screen', 3]) {
      assert.equal(parseValues(options, { input }).input, 'Microphone');
    }
  });
});

describe('Record Audio: the Mac’s sound, as main gives it', () => {
  const origin = 'app://bundle/main_window';
  const page = { url: `${origin}/#/record-audio` };
  const asked = (
    change: Partial<DisplayRequest<{ url: string }>> = {},
  ): DisplayRequest<{ url: string }> => ({
    frame: page,
    audioRequested: true,
    userGesture: true,
    ...change,
  });
  const context = { origin, frames: [page], macos: '15.5' };

  test('the main window’s page, at a click, gets the sound and itself', () => {
    const answer = systemAudioAnswer(asked(), context);
    assert.deepEqual(answer, { video: page, audio: 'loopback' });
    // The picture is of the page itself: never a screen or a window.
    assert.equal(answer?.video, page);
  });

  test('another frame or window is refused, whatever its address', () => {
    const embedded = { url: `${origin}/#/record-audio` };
    assert.equal(systemAudioAnswer(asked({ frame: embedded }), context), null);
    assert.equal(systemAudioAnswer(asked({ frame: null }), context), null);
    assert.equal(
      systemAudioAnswer(asked(), { ...context, frames: [null] }),
      null,
    );
  });

  test('Record Meeting’s window, at a click, gets the sound too', () => {
    const meeting = { url: `${origin}/meeting` };
    assert.deepEqual(
      systemAudioAnswer(asked({ frame: meeting }), {
        ...context,
        frames: [page, meeting],
      }),
      { video: meeting, audio: 'loopback' },
    );
    // Closed, its frame is no longer one that may ask.
    assert.equal(
      systemAudioAnswer(asked({ frame: meeting }), {
        ...context,
        frames: [page, null],
      }),
      null,
    );
  });

  test('a page from elsewhere is refused, in the main window too', () => {
    for (const url of [
      'https://example.com/',
      `${origin}_evil/`,
      `${origin}.example.com/`,
      'app://bundle/launcher/',
    ]) {
      const frame = { url };
      assert.equal(
        systemAudioAnswer(asked({ frame }), { ...context, frames: [frame] }),
        null,
        url,
      );
    }
  });

  test('without a click, or without asking for sound, nothing is given', () => {
    assert.equal(
      systemAudioAnswer(asked({ userGesture: false }), context),
      null,
    );
    assert.equal(
      systemAudioAnswer(asked({ audioRequested: false }), context),
      null,
    );
  });

  test('on a Mac too old for it, nothing is given', () => {
    assert.equal(
      systemAudioAnswer(asked(), { ...context, macos: '12.6' }),
      null,
    );
  });

  test('an address is under the origin only at a separator', () => {
    assert.equal(underOrigin(origin, origin), true);
    assert.equal(underOrigin(`${origin}/`, origin), true);
    assert.equal(underOrigin(`${origin}#/x`, origin), true);
    assert.equal(underOrigin(`${origin}?a=1`, origin), true);
    assert.equal(underOrigin(`${origin}2/`, origin), false);
    assert.equal(underOrigin('app://bundle/', origin), false);
  });
});
