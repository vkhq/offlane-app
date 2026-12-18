import { useEffect, useState } from 'react';

import type { CaptureOptions } from 'offlane-core/shared/capture/types';
import { isCaptureDelay } from 'offlane-core/shared/capture/types';
import { CARDS_KEY } from '../../shared/capture/cardScreen';
import { Select } from './LauncherSettings';
import { Row, Section, Switch } from './settingsParts';
import { LAUNCHER_CAPTURES } from '../settings/launcher/group';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A wait, in words. */
const delayLabel = (seconds: number) =>
  seconds === 0 ? 'None' : `${seconds} Seconds`;

/**
 * Settings › Launcher › Captures: how long to wait before a capture taken
 * from the launcher or by hotkey, and whether a window keeps its shadow,
 * which the core keeps; and the key that reaches the capture cards. Shown
 * only where `window.captureOptions` exists.
 */
export function LauncherCaptures() {
  const api = window.captureOptions;
  const [options, setOptions] = useState<CaptureOptions | null>(null);
  const [delays, setDelays] = useState<number[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!api) return;
    let gone = false;
    api.get().then(
      (answer) => {
        if (gone) return;
        setOptions(answer.options);
        setDelays(answer.delays.filter(isCaptureDelay).sort((a, b) => a - b));
      },
      (failure: unknown) => {
        if (!gone) setError(errorText(failure));
      },
    );
    return () => {
      gone = true;
    };
  }, [api]);

  if (!api || !options) return null;

  const save = (patch: Partial<CaptureOptions>) => {
    setError('');
    api.set(patch).then(
      (answer) => setOptions(answer.options),
      (failure: unknown) => setError(errorText(failure)),
    );
  };

  return (
    <Section
      title={LAUNCHER_CAPTURES.name}
      anchor={LAUNCHER_CAPTURES.id}
      detail="For Capture Area, Window, Screen and the others, from the launcher or by hotkey"
    >
      <Row
        label="Wait Before Capturing"
        note="Time to open a menu or move the pointer before the picture is taken."
      >
        <Select
          label="Wait before capturing"
          value={String(options.delay)}
          options={delays.map((seconds) => ({
            value: String(seconds),
            label: delayLabel(seconds),
          }))}
          onChange={(value) => {
            const delay = Number(value);
            if (isCaptureDelay(delay)) save({ delay });
          }}
        />
      </Row>
      <Row
        label="Window Shadow"
        note="Capture Window keeps the shadow round the window, as macOS draws it."
      >
        <Switch
          label="Window Shadow"
          checked={options.shadow}
          onChange={(shadow) => save({ shadow })}
        />
      </Row>
      <Row
        label="Reach the Capture Cards"
        note="Gives the cards the keys from any app while they show. The card the keys are on stays until they leave it, and Tab moves between cards."
      >
        <kbd className="flex shrink-0 gap-1 font-sans">
          {[...CARDS_KEY.shown].map((key) => (
            <span
              key={key}
              className="grid h-5.5 min-w-5.5 place-items-center rounded-md bg-group px-1.5 text-[11px] font-medium text-ink-soft"
            >
              {key}
            </span>
          ))}
        </kbd>
      </Row>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </Section>
  );
}
