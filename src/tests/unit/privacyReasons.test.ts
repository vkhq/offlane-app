// SPDX-License-Identifier: GPL-3.0-or-later
// The reasons the app's Info.plist gives macOS for what it guards. macOS
// ends a process that asks for one of these with no reason the moment it
// asks, and the development build hides the mistake, so each reason the
// core's Mac helper can ask for is checked to be here: every command it
// takes is listed with the reasons it needs, so a command a new core adds
// fails here until it is looked at.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  HELPER_COMMANDS,
  HELPER_WATCHES,
} from 'offlane-core/shared/helper/protocol';
import {
  ALL_REASON_KEYS,
  REASON_KEYS,
} from 'offlane-core/shared/launcher/permissionCheck';
import { FOLDER_REASONS, PRIVACY_REASONS } from '../../build/privacyReasons';

const root = path.resolve(__dirname, '..', '..', '..');

const MICROPHONE = ['NSMicrophoneUsageDescription'];
const SPEECH = ['NSSpeechRecognitionUsageDescription'];
// The full-access key from macOS 14, and the older one macOS 13 reads.
const CALENDARS = [
  'NSCalendarsFullAccessUsageDescription',
  'NSCalendarsUsageDescription',
];
const REMINDERS = [
  'NSRemindersFullAccessUsageDescription',
  'NSRemindersUsageDescription',
];
const LOCATION = [
  'NSLocationUsageDescription',
  'NSLocationWhenInUseUsageDescription',
];

/** What each of the helper's commands and watches may ask macOS for, by
 *  the reasons that asking needs. Screen Recording, Accessibility and the
 *  like are allowed in System Settings and need none. */
const NEEDS: Record<string, readonly string[]> = {
  capabilities: [],
  'recognize-text': [],
  'read-codes': [],
  'make-qr': [],
  voices: [],
  'lift-subject': [],
  transcribe: SPEECH,
  'speech-language': SPEECH,
  translate: [],
  'translation-language': [],
  generate: [],
  'count-tokens': [],
  'replace-audio': [],
  'burn-subtitles': [],
  'probe-media': [],
  'extract-audio': [],
  'audio-devices': [],
  'audio-set': [],
  'microphone-access': MICROPHONE,
  'microphone-in-use': [],
  // It looks at each permission the launcher lists, without asking.
  'permission-probe': ALL_REASON_KEYS,
  'travel-time': LOCATION,
  'capture-pick': [],
  'capture-take': [],
  'join-recording': [],
  'calendar-access': CALENDARS,
  'calendar-list': CALENDARS,
  'calendar-events': CALENDARS,
  'calendar-add': CALENDARS,
  'calendar-remove': CALENDARS,
  'reminder-access': REMINDERS,
  'reminder-lists': REMINDERS,
  'reminder-add': REMINDERS,
  'reminder-day': REMINDERS,
  'reminder-done': REMINDERS,
  'reminder-move': REMINDERS,
  'reminder-remove': REMINDERS,
  'watch-audio': [],
  'capture-microphone': MICROPHONE,
  speak: [],
  'capture-scroll': [],
  // A screen recording may take in the microphone, the camera and the
  // Mac's own sound.
  'record-screen': [
    ...MICROPHONE,
    'NSCameraUsageDescription',
    'NSAudioCaptureUsageDescription',
  ],
};

const given = PRIVACY_REASONS as Record<string, string>;

describe('the reasons Offlane gives macOS', () => {
  test('every command the helper takes is looked at here', () => {
    assert.deepEqual(
      [...HELPER_COMMANDS, ...HELPER_WATCHES].sort(),
      Object.keys(NEEDS).sort(),
    );
  });

  test('every reason the helper can ask for is there', () => {
    for (const [command, keys] of Object.entries(NEEDS)) {
      for (const key of keys) {
        assert.ok(Object.hasOwn(given, key), `${command} needs ${key}`);
      }
    }
  });

  test('every reason the permission check looks for is there', () => {
    for (const [permission, keys] of Object.entries(REASON_KEYS)) {
      for (const key of keys) {
        assert.ok(Object.hasOwn(given, key), `${permission} needs ${key}`);
      }
    }
  });

  test('Reminders and Calendars have their older keys for macOS 13', () => {
    assert.equal(
      given.NSRemindersUsageDescription,
      given.NSRemindersFullAccessUsageDescription,
    );
    assert.equal(
      given.NSCalendarsUsageDescription,
      given.NSCalendarsFullAccessUsageDescription,
    );
  });

  test('each says something, in a sentence that names Offlane', () => {
    for (const [key, reason] of Object.entries(given)) {
      assert.match(key, /^NS\w+UsageDescription$/, key);
      assert.match(reason, /^Offlane .+\.$/, key);
      assert.ok(reason.length < 500, key);
    }
  });

  test('Forge puts them in the app’s Info.plist, and the folders’ in its helpers’', () => {
    const forge = readFileSync(path.join(root, 'forge.config.mts'), 'utf8');
    assert.match(forge, /extendInfo: \{\s*\.\.\.PRIVACY_REASONS,/);
    assert.match(forge, /extendHelperInfo: FOLDER_REASONS,/);
    for (const key of Object.keys(FOLDER_REASONS)) {
      assert.ok(Object.hasOwn(given, key), key);
    }
  });
});
