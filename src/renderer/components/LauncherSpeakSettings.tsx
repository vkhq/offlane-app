import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import type { EngineOffer } from 'offlane-core/shared/engines';
import { acceleratorFromKey } from 'offlane-core/shared/launcher/hotkey';
import type {
  LauncherSettingsPatch,
  LauncherSettingsState,
} from 'offlane-core/shared/launcher/types';
import {
  engineChoices,
  engineSetting,
  microphoneChoices,
  microphoneSetting,
  type SpeakMicrophone,
  speakKeyLabel,
  speakKeyOf,
  speakNote,
} from '../../shared/launcher/speakSettings';
import { manageEngines } from '../toolkit/engines';
import { Select } from './LauncherSettings';
import { Row, softButton, Switch } from './settingsParts';

/**
 * Settings › Launcher › Speak to Type's first rows: the switch that turns
 * it on, with how it stands under it, and while it is on, the key it
 * listens for, the microphone it hears and the engine that writes the
 * words. The core checks each as it saves it, and asks macOS for what it
 * needs as it is turned on. Its own part so it can be drawn before the
 * history below has loaded.
 */
export function SpeakToTypeRows({
  state,
  save,
  offers,
  onError,
}: {
  state: LauncherSettingsState;
  save: (patch: LauncherSettingsPatch) => void;
  /** Every speech engine, ready or not; null while they aren't known. */
  offers: readonly EngineOffer[] | null;
  onError: (failure: unknown) => void;
}) {
  const on = state.speakToType;
  const status = state.speakToTypeStatus;
  // Null until the core has listed them, so the one chosen isn't said to
  // be missing meanwhile.
  const [microphones, setMicrophones] = useState<SpeakMicrophone[] | null>(
    null,
  );
  /** Whether a new key is being pressed for it. */
  const [recording, setRecording] = useState(false);
  // Recording holds every hotkey off; this makes sure it ends if the
  // window closes mid-recording.
  const recordingRef = useRef(false);
  // The latest, for the effect below, which runs once.
  const failedRef = useRef(onError);
  failedRef.current = onError;

  useEffect(() => {
    const listing = window.speakToType;
    if (!on || !listing) return;
    let gone = false;
    const load = () => {
      listing.microphones().then(
        (found) => {
          if (!gone) setMicrophones(found);
        },
        (failure: unknown) => {
          if (!gone) failedRef.current(failure);
        },
      );
    };
    load();
    // One may have been plugged in or out meanwhile.
    window.addEventListener('focus', load);
    return () => {
      gone = true;
      window.removeEventListener('focus', load);
    };
  }, [on]);

  useEffect(
    () => () => {
      if (recordingRef.current) {
        window.launcherSettings?.stopRecording().catch(() => {});
      }
    },
    [],
  );

  const startRecording = () => {
    recordingRef.current = true;
    setRecording(true);
    window.launcherSettings?.startRecording().catch(onError);
  };

  const stopRecording = async () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    await window.launcherSettings?.stopRecording();
  };

  const pressed = (event: KeyboardEvent) => {
    if (!recording) return;
    event.preventDefault();
    event.stopPropagation();
    const plain =
      !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    if (event.key === 'Escape' && plain) {
      stopRecording().catch(onError);
      return;
    }
    const accelerator = acceleratorFromKey(event);
    if (!accelerator) return; // still holding modifiers
    const key = speakKeyOf(accelerator);
    stopRecording().then(() => {
      if (key) save({ speakToTypeKey: key });
      else onError(new Error('Speak to Type can’t listen for that key.'));
    }, onError);
  };

  const note = speakNote(on, status);
  return (
    <>
      <Row
        label="Enable Speak to Type"
        note={
          note.warning ? (
            <span className="text-red-600">{note.text}</span>
          ) : (
            note.text
          )
        }
      >
        {on && status.available && status.engine === null && (
          <button type="button" onClick={manageEngines} className={softButton}>
            Open Engines
          </button>
        )}
        <Switch
          label="Enable Speak to Type"
          checked={on}
          onChange={(speakToType) => {
            if (!speakToType) stopRecording().catch(onError);
            save({ speakToType });
          }}
        />
      </Row>
      {on && (
        <>
          <Row
            label="Key"
            note={
              recording
                ? 'Press the new shortcut, with ⌘, ⌃ or ⌥. Esc cancels.'
                : 'Hold it and speak, or tap it to start and again to stop. Click to change it.'
            }
          >
            {!recording && state.speakToTypeKey !== null && (
              <button
                type="button"
                onClick={() => save({ speakToTypeKey: null })}
                className={softButton}
              >
                Use Default
              </button>
            )}
            <button
              type="button"
              aria-label={speakKeyLabel(status)}
              onClick={() =>
                recording ? stopRecording().catch(onError) : startRecording()
              }
              onBlur={() => stopRecording().catch(onError)}
              onKeyDown={pressed}
              className={`min-w-28 rounded-lg px-3 py-1 text-center font-sans text-[13px] font-medium ${
                recording
                  ? 'bg-canvas text-ink-soft ring-2 ring-accent'
                  : 'bg-group text-ink'
              }`}
            >
              {recording ? 'Press keys…' : status.keyLabel}
            </button>
          </Row>
          <Row label="Microphone" note="The microphone it listens with.">
            <Select
              label="Speak to Type microphone"
              value={state.speakToTypeMicrophone ?? ''}
              options={microphoneChoices(
                microphones,
                state.speakToTypeMicrophone,
              )}
              onChange={(value) =>
                save({ speakToTypeMicrophone: microphoneSetting(value) })
              }
            />
          </Row>
          <Row
            label="Engine"
            note="What writes the words. Automatic uses macOS’s where this Mac has it, else the quickest Whisper downloaded."
          >
            <Select
              label="Speak to Type engine"
              value={state.speakToTypeEngine ?? ''}
              options={engineChoices(offers, state.speakToTypeEngine)}
              onChange={(value) =>
                save({ speakToTypeEngine: engineSetting(value) })
              }
            />
          </Row>
        </>
      )}
    </>
  );
}
