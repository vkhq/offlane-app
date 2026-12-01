import {
  type OptionValues,
  type Options,
  type SettingValue,
} from '../../shared/tools';
import {
  differsFromDefaults,
  resetValues,
  startingValues,
} from '../../shared/toolSettings';
import { rememberedFor } from '../rememberedSettings';
import { useTabState } from '../tabState';

/**
 * A tool's option values, by key, kept with the tab like `useTabState`. A
 * value saved under a key the options no longer have is dropped, and a new
 * option starts at its default, so options can be added, removed, renamed or
 * reordered freely. A new page starts from what the tool was last run with
 * (`toolId`), of what it keeps; what its tab holds wins over that.
 */
export function useToolForm<O extends Options>(options: O, toolId?: string) {
  // Set as the page first shows, so the record of what it ran with never
  // changes after, whatever is run elsewhere meanwhile.
  const [saved, setSaved] = useTabState<Record<string, SettingValue>>(
    'values',
    () =>
      startingValues(
        options,
        undefined,
        toolId === undefined ? undefined : rememberedFor(toolId),
      ),
  );
  const values = startingValues(options, saved, undefined);
  // Whether any option was changed by hand: a tab with one isn't empty, so
  // opening the tool again doesn't reuse it (see tabWork.ts).
  const [edited, setEdited] = useTabState('edited', false);
  const setValue = (key: keyof O & string, value: SettingValue) => {
    setSaved((current) => ({ ...current, [key]: value }));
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
  return [values as OptionValues<O>, setValue, reset] as const;
}
