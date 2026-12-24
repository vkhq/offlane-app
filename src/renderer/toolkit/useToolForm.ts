import { useEffect } from 'react';

import {
  type OptionValues,
  type Options,
  type SettingValue,
  secretKeys,
  withoutSecrets,
} from 'offlane-core/shared/tools';
import {
  differsFromDefaults,
  resetValues,
  startingValues,
} from 'offlane-core/shared/toolSettings';
import { rememberedFor } from '../rememberedSettings';
import type { Held } from '../sessions';
import { SECRET_KEY, useTabState } from '../tabState';

/**
 * A tool's option values, by key, kept with the tab like `useTabState`. A
 * value saved under a key the options no longer have is dropped, and a new
 * option starts at its default, so options can be added, removed, renamed or
 * reordered freely. A new page starts from what the tool was last run with
 * (`toolId`), of what it keeps; what its tab holds wins over that.
 *
 * What is typed in a password option is kept apart, with the tab but never
 * in its saved session, so History never holds a password.
 */
export function useToolForm<O extends Options>(options: O, toolId?: string) {
  /** What a new page of it starts from. */
  const first = () => ({
    ...withoutSecrets(
      options,
      startingValues(
        options,
        undefined,
        toolId === undefined ? undefined : rememberedFor(toolId),
      ),
    ),
  });
  // Set as the page first shows, so the record of what it ran with never
  // changes after, whatever is run elsewhere meanwhile.
  const [saved, setSaved] = useTabState<Record<string, SettingValue>>(
    'values',
    first,
  );
  const [secrets, setSecrets] = useTabState<Record<string, SettingValue>>(
    `${SECRET_KEY}values`,
    {},
  );
  // A session saved before passwords were kept apart may still hold one:
  // it is let go of, so the session is saved again without it.
  const clean = withoutSecrets(options, saved);
  useEffect(() => {
    if (clean !== saved) setSaved(clean);
  }, [clean, saved, setSaved]);
  const values = valuesOf(options, clean, secrets);
  // Whether any option was changed by hand: a tab with one isn't empty, so
  // opening the tool again doesn't reuse it (see tabWork.ts).
  const [edited, setEdited] = useTabState('edited', false);
  const setValue = (key: keyof O & string, value: SettingValue) => {
    if (options[key]?.kind === 'password') {
      setSecrets((current) => ({ ...current, [key]: value }));
    } else {
      setSaved((current) => ({ ...current, [key]: value }));
    }
    if (!edited) setEdited(true);
  };
  /** Puts back the defaults of what may be remembered (Reset to Defaults);
   *  none while they are what they are. */
  const reset = differsFromDefaults(options, values)
    ? () => {
        setSaved((current) =>
          resetValues(options, startingValues(options, current, undefined)),
        );
        if (!edited) setEdited(true);
      }
    : undefined;
  /** Sets values the page chose from its files (see StandardTool.fit),
   *  while nothing has been changed by hand: a choice the person made is
   *  never undone, and these don't count as made by hand. */
  const fit = (patch: Record<string, SettingValue>) => {
    if (edited) return;
    const kept = withoutSecrets(options, patch);
    setSaved((current) => ({ ...current, ...kept }));
  };
  /** Puts every option as a new page has it, once the files they were
   *  chosen for have gone. */
  const startAgain = () => {
    setSaved(first());
    setSecrets({});
    setEdited(false);
  };
  return [values as OptionValues<O>, setValue, reset, fit, startAgain] as const;
}

const valuesOf = <O extends Options>(
  options: O,
  clean: Record<string, SettingValue>,
  secrets: Record<string, SettingValue>,
) =>
  startingValues(
    options,
    { ...clean, ...withoutStale(secrets, secretKeys(options)) },
    undefined,
  );

/** The option values a page holds, drawn or not. */
export const heldValues = <O extends Options>(options: O, held: Held) =>
  valuesOf(
    options,
    withoutSecrets(options, held('values', {})),
    held(`${SECRET_KEY}values`, {}),
  ) as OptionValues<O>;

/** Of `secrets`, only those under keys that still hold a password. */
function withoutStale(
  secrets: Readonly<Record<string, SettingValue>>,
  keys: readonly string[],
): Record<string, SettingValue> {
  return Object.fromEntries(
    keys
      .filter((key) => Object.hasOwn(secrets, key))
      .map((key) => [key, secrets[key]]),
  );
}

/**
 * `values` as a run sends them: each typed password swapped for a ticket
 * main gives for it, good for this one run in this window, so the password
 * itself never travels with the run or its record.
 */
export async function withTickets<V extends Record<string, SettingValue>>(
  options: Options,
  values: V,
): Promise<V> {
  const keys = secretKeys(options).filter(
    (key) => typeof values[key] === 'string' && values[key] !== '',
  );
  if (keys.length === 0) return values;
  const swapped: Record<string, SettingValue> = { ...values };
  for (const key of keys) {
    swapped[key] = await window.pdf.setSecret(null, String(values[key]));
  }
  return swapped as V;
}
