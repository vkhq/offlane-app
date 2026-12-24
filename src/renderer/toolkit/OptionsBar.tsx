import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import {
  type MacChoiceSetting,
  type OptionValues,
  type Options,
  type Setting,
  type SettingValue,
  choiceUnavailable,
  clock,
  engineOption,
  fitLanguage,
  inBar,
  isHexColour,
  macChoiceName,
  offeredLater,
  parseClock,
} from 'offlane-core/shared/tools';
import { firstChoice, orderChoices } from 'offlane-core/shared/helper/reasons';
import {
  type EngineOffer,
  canChoose,
  offerState,
} from 'offlane-core/shared/engines';
import { ArrowRight, ChevronDown } from '../components/icons';
import { FlowLink } from './Flow';
import { partsEngine } from 'offlane-core/shared/engineDownloads';
import { openEngineSheet } from '../engines/downloads';
import { openSettings } from '../settingsModal';
import {
  addLanguage,
  chosenEngine,
  manageEngines,
  useLanguageChoices,
} from './engines';
import { barStep } from './runKeys';
import { useCoreAway } from '../coreState';
import { useDraft } from '../drafts';
import { SelectMenu } from './SelectMenu';
import { SavesToLine } from './SavesTo';

/**
 * A tool's options and its action. The options are a menu bar, as macOS
 * has: each option's name in one row on a light grey strip (a shade
 * deeper at its foot), which stands off the white canvas, and
 * pressing one drops down its menu, the choice made ticked. Each option is
 * capped in width, so all of them stay in one row, in view. Each name has what it is set to beneath it. The action
 * is its own button under the bar, centred on the flow and linked to the
 * bar by an arrow, as each step leads to the next; `beforeAction` puts a
 * step between them. Under the action, `savesTo` says where its results
 * will be saved (see SavesTo.tsx).
 *
 * `disabled`, once a step has run, keeps the bar as a record of what was
 * chosen, faded: its options no longer open, and there is no action. With no options there is only the action, and nothing once run.
 */
export function OptionsBar<O extends Options>({
  options,
  values,
  hints,
  onChange,
  onReset,
  onFile,
  action,
  onRun,
  busy = false,
  heldBecause = null,
  heldQuiet = false,
  disabled = false,
  shortcut,
  focusAction = false,
  beforeAction,
  inPlaceOfAction,
  savesTo = null,
  engineOffers,
  toolId,
}: {
  options: O;
  values: OptionValues<O>;
  /** Words beside a select's choices, by option and choice (an editor's,
   *  from what it knows of the file). */
  hints?: Record<string, Record<string, string>>;
  onChange: (key: keyof O & string, value: SettingValue) => void;
  /** Puts the settings back to their defaults: offered at the foot of each
   *  option's menu while they differ, so the bar itself never moves. */
  onReset?: () => void;
  /** The file picked for a file option; its name goes to `onChange`. */
  onFile?: (key: keyof O & string, file: File) => void;
  /** The button's words; without them, the bar is drawn alone, to set
   *  options that are run elsewhere (a recipe's step). */
  action?: string;
  onRun?: () => void;
  /** Holds the action while a run is starting. */
  busy?: boolean;
  /** Why the action is held, when it is for a reason the page shows under
   *  it (every PDF added is a scan): the button's description too, so a
   *  screen reader hears why it is dimmed with it. */
  heldBecause?: string | null;
  /** Held for what was read of the files themselves (see
   *  StandardTool.useHeld), it is drawn as a quiet button, not the main
   *  one, as the way on is another (Make Searchable PDF). */
  heldQuiet?: boolean;
  disabled?: boolean;
  /** The key that runs it, shown quietly on the button: "⌘↵". */
  shortcut?: string;
  /** The button takes the focus as it first shows. */
  focusAction?: boolean;
  /** A step between the bar and the action, such as a preview of what it
   *  will make (see RunSection); it brings its own link from the bar. */
  beforeAction?: ReactNode;
  /** Shown instead of the action: why it can't run on this Mac (see
   *  ReasonCard). */
  inPlaceOfAction?: ReactNode;
  /** Where its results will be saved, said under the action and read as
   *  part of its description; null while not known. */
  savesTo?: string | null;
  /** The engines the tool offers (see useEngineOffers), for its Engine
   *  option; null while they aren't known. Every bar is given them: one
   *  that wasn't would say "Checking…" for ever. */
  engineOffers: readonly EngineOffer[] | null;
  /** The tool, which switches to an engine downloaded from its menu. */
  toolId?: string;
}) {
  // The engine it runs on, which greys what that engine can't make.
  const engine = chosenEngine(options, values, engineOffers);
  const hasEngine = engineOption(options) !== null;
  // Only the options the choices made so far call for.
  const entries = Object.entries(options).filter(([key]) =>
    inBar(options, key, values),
  );
  const button = useRef<HTMLButtonElement>(null);
  const savesToId = useId();
  // While Offlane's core is away nothing can run: the action is held, and
  // says why.
  const away = useCoreAway();
  const held = busy || away !== null;
  // Its key is shown only while it would run it: held, ⌘↵ does nothing.
  const keyShown = !!shortcut && !held;
  // Why it is held, as its description, before where it saves: both are
  // named by aria-describedby, as a browser hears aria-description only
  // when there is none.
  const heldWhy = held ? (away ?? heldBecause) : null;
  const heldId = useId();
  const describedBy = [heldWhy && heldId, savesTo && savesToId]
    .filter(Boolean)
    .join(' ');
  // Without scrolling: the canvas shows what it wants in view itself.
  useEffect(() => {
    if (focusAction) button.current?.focus({ preventScroll: true });
  }, [focusAction]);

  return (
    <div className="flex flex-col items-center">
      {entries.length > 0 && (
        <div
          role="menubar"
          aria-label="Options"
          // ← and → move between the options, as in a menu bar; Tab still
          // goes through each. Only from an option itself: its menu, drawn
          // elsewhere, passes its keys up to here too.
          onKeyDown={(event) => {
            const titles = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                ':scope > button',
              ),
            ];
            const at = titles.indexOf(event.target as HTMLButtonElement);
            const to = barStep(event.key, at, titles.length);
            if (to === null || event.altKey || event.metaKey) return;
            event.preventDefault();
            titles[to].focus();
          }}
          className="flex max-w-full items-stretch justify-center gap-0 rounded-[18px] bg-linear-to-b from-group to-field p-1.5 shadow-lift"
        >
          {entries.map(([key, setting]) => (
            <Title
              key={key}
              setting={setting}
              value={values[key]}
              hints={hints?.[key]}
              engine={engine}
              hasEngine={hasEngine}
              offers={engineOffers}
              toolId={toolId}
              readOnly={disabled}
              onReset={disabled ? undefined : onReset}
              onChange={(value) => onChange(key, value)}
              onFile={(file) => onFile?.(key, file)}
            />
          ))}
        </div>
      )}
      {beforeAction && <div className="w-full">{beforeAction}</div>}
      {!disabled &&
        action !== undefined &&
        (entries.length > 0 || beforeAction) && <FlowLink />}
      {!disabled && action !== undefined && inPlaceOfAction}
      {!disabled && action !== undefined && !inPlaceOfAction && (
        // Said to be off while a run starts, never made so: disabling it
        // as it is pressed would throw the focus out of the page.
        <button
          ref={button}
          type="button"
          data-run-button
          aria-disabled={held}
          title={away ?? undefined}
          onClick={() => {
            if (!held) onRun?.();
          }}
          aria-keyshortcuts={keyShown ? 'Meta+Enter' : undefined}
          aria-describedby={describedBy || undefined}
          // Held by what was read of its files, it is drawn as a quiet
          // button, not the main one: the way on is another.
          className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold ${
            held && heldQuiet
              ? 'bg-well text-ink-soft'
              : 'bg-ink text-canvas aria-disabled:opacity-40'
          }`}
        >
          {action}
          {keyShown && (
            <kbd aria-hidden className="font-sans font-medium opacity-50">
              {shortcut}
            </kbd>
          )}
          <ArrowRight size={14} />
        </button>
      )}
      {!disabled && action !== undefined && !inPlaceOfAction && heldWhy && (
        // Read only as the button's description: the words are shown under
        // it already, by the page.
        <span id={heldId} hidden>
          {heldWhy}
        </span>
      )}
      {!disabled && action !== undefined && !inPlaceOfAction && savesTo && (
        <SavesToLine id={savesToId} line={savesTo} className="mt-1.5" />
      )}
    </div>
  );
}

/**
 * An option in the bar: lit under the pointer, and held lit while its menu
 * is open, as a menu bar's titles are. Its value may widen it to 128px (the
 * cap is on the value, below, not on the option); one longer is cut short,
 * the tooltip saying it all. Its name is never cut: the option is never
 * narrower than its name, however long, and in a narrow window only the
 * values give way, so the options stay in one row.
 */
const title =
  'flex cursor-default flex-col items-start rounded-[12px] px-2.5 py-2 text-left whitespace-nowrap enabled:hover:bg-ink/[0.07] aria-expanded:bg-ink/[0.12] disabled:opacity-50';
/** A field inside a menu: a row of its own, as wide as the menu. */
const field =
  'h-[26px] w-full min-w-0 rounded-[7px] bg-canvas/80 px-2 text-ink outline-none select-text placeholder:text-ink-faint focus:ring-2 focus:ring-accent disabled:bg-transparent';

/** What an option is set to, as its title's tooltip says it. */
function shownValue(setting: Setting, value: SettingValue) {
  switch (setting.kind) {
    case 'slider':
      return `${value}%`;
    case 'toggle':
      return value ? 'On' : 'Off';
    case 'number':
      return setting.time
        ? clock(Number(value))
        : `${value}${setting.unit ?? ''}`;
    case 'password':
      return value ? 'Set' : 'None';
    case 'info':
      return setting.value;
    case 'macChoice':
      return macChoiceName(setting, String(value)) ?? 'Choose…';
    case 'colour':
      return String(value).toUpperCase();
    default:
      return String(value) || 'None';
  }
}

/**
 * How wide an option's value may widen it in the bar, as a width class:
 * most are a word or two; a value with the editor's words after it may run
 * longer, and so may an engine's name ("Document Converter"), which is
 * shown whole rather than cut, as it is the one thing the option says.
 */
export function valueCap(kind: Setting['kind'], hinted: boolean): string {
  if (hinted) return 'max-w-44';
  return kind === 'engine' ? 'max-w-36' : 'max-w-27';
}

/** One option: its name in the bar, and the menu it opens. */
function Title({
  setting: given,
  value,
  hints,
  engine,
  hasEngine,
  offers,
  toolId,
  readOnly,
  onReset,
  onChange,
  onFile,
}: {
  setting: Setting;
  value: SettingValue;
  hints?: Record<string, string>;
  /** The engine the tool runs on, if it has an Engine option. */
  engine: EngineOffer | null;
  /** Whether the tool has an Engine option. */
  hasEngine: boolean;
  offers: readonly EngineOffer[] | null;
  toolId?: string;
  readOnly: boolean;
  onReset?: () => void;
  onChange: (value: SettingValue) => void;
  onFile: (file: File) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  // A Language option lists what the engine doing its work can do.
  const language = useLanguageChoices(
    given.kind === 'macChoice' ? given : null,
    engine,
    hasEngine,
  );
  const setting: Setting = language.setting ?? given;
  const hinted =
    setting.kind === 'select' && setting.hintInBar
      ? hints?.[String(value)]
      : undefined;
  const shown =
    setting.kind === 'engine'
      ? (engine?.name ?? 'Checking…')
      : `${shownValue(setting, value)}${hinted ? ` (${hinted})` : ''}`;
  const menu = {
    label: setting.label,
    hint: `${setting.label}: ${shown}`,
    align: 'start' as const,
    // Once run, it shows what was chosen but no longer opens.
    disabled: readOnly,
    className: title,
    // Its name, ending in a chevron as it opens a menu, and what it is set
    // to beneath, in a softer grey.
    children: (
      <>
        <span className="flex items-center gap-1 text-[13px] leading-4 font-medium text-ink">
          {setting.label}
          <ChevronDown
            size={12}
            strokeWidth={2.25}
            className="shrink-0 text-ink-faint"
          />
        </span>
        {/* The value fills the option's width but sets none of it, so
            it is cut short rather than the name... */}
        <span className="mt-0.5 w-0 min-w-full truncate text-[12px] leading-4 text-ink-soft">
          {shown}
        </span>
        {/* ...while this unseen copy widens the option to fit it, up to
            the cap. It may break anywhere, so it never stops the option
            narrowing to its name. */}
        <span
          aria-hidden
          className={`h-0 ${valueCap(setting.kind, !!hinted)} overflow-hidden text-[12px] break-all whitespace-normal`}
        >
          {shown}
        </span>
      </>
    ),
  };

  // Reset to Defaults, at the foot of a menu of choices, while there is
  // anything to put back.
  const resetChoice: [string, string][] = onReset
    ? [[resetDefaults, 'Reset to Defaults']]
    : [];
  /** A choice made, or the reset picked. */
  const choose = (chosen: string, pick: () => void) => {
    if (chosen === resetDefaults) onReset?.();
    else pick();
  };

  switch (setting.kind) {
    case 'select': {
      // What the engine chosen can't make is greyed, saying so; never
      // changed for something else.
      const greyed = new Map(
        setting.options.flatMap((option) => {
          const words = choiceUnavailable(setting, option, engine);
          return words ? [[option, words] as const] : [];
        }),
      );
      return (
        <SelectMenu
          {...menu}
          value={String(value)}
          choices={[
            // A choice not offered yet, or not by this engine, is greyed,
            // saying why.
            ...setting.options.map(
              (option): [string, string, string?, boolean?] =>
                offeredLater(setting, option)
                  ? [option, option, setting.later?.[option], true]
                  : [option, option, greyed.get(option) ?? hints?.[option]],
            ),
            ...resetChoice,
          ]}
          unavailable={new Set(greyed.keys())}
          onChange={(chosen) => choose(chosen, () => onChange(chosen))}
        />
      );
    }
    case 'engine':
      return (
        <EngineMenu
          menu={menu}
          engine={engine}
          offers={offers}
          toolId={toolId}
          resetChoice={resetChoice}
          onChange={(chosen) => choose(chosen, () => onChange(chosen))}
        />
      );
    case 'slider':
      // Picks from tens, keeping its own value if it is between.
      return (
        <SelectMenu
          {...menu}
          value={String(value)}
          choices={[
            ...[...new Set([...tens, Number(value)])]
              .sort((a, b) => b - a)
              .map((option): [string, string] => [
                String(option),
                `${option}%`,
              ]),
            ...resetChoice,
          ]}
          onChange={(chosen) => choose(chosen, () => onChange(Number(chosen)))}
        />
      );
    case 'toggle':
      return (
        <SelectMenu
          {...menu}
          value={value ? 'on' : 'off'}
          choices={[['on', 'On'], ['off', 'Off'], ...resetChoice]}
          onChange={(chosen) => choose(chosen, () => onChange(chosen === 'on'))}
        />
      );
    case 'macChoice':
      return (
        <MacChoiceMenu
          menu={menu}
          setting={setting}
          list={language.list}
          adds={language.adds}
          toolId={toolId}
          value={String(value)}
          readOnly={readOnly}
          resetChoice={resetChoice}
          onChange={(chosen) => choose(chosen, () => onChange(chosen))}
        />
      );
    case 'info':
      // Nothing to choose: the one thing it can be, ticked.
      return (
        <SelectMenu
          {...menu}
          readOnly
          value={setting.value}
          choices={[[setting.value, setting.value]]}
          onChange={() => {}}
        />
      );
    case 'number':
    case 'text':
    case 'password':
      // A menu holding a field, typed into in place.
      if (setting.kind === 'number' && setting.time) {
        return (
          <SelectMenu
            {...menu}
            value=""
            choices={[]}
            onChange={() => {}}
            field={
              <label className="flex min-w-48 items-center p-[3px]">
                <TimeField
                  label={setting.label}
                  seconds={Number(value)}
                  disabled={readOnly}
                  onChange={onChange}
                />
              </label>
            }
          />
        );
      }
      return (
        <SelectMenu
          {...menu}
          value=""
          choices={[]}
          onChange={() => {}}
          field={
            <label className="flex min-w-48 items-center gap-1.5 p-[3px] text-ink-soft">
              <input
                type={setting.kind}
                min={setting.kind === 'number' ? 0 : undefined}
                disabled={readOnly}
                aria-label={setting.label}
                value={
                  setting.kind === 'number' ? Number(value) : String(value)
                }
                placeholder={
                  setting.kind === 'number'
                    ? undefined
                    : (setting.placeholder ?? setting.label)
                }
                onChange={(event) =>
                  onChange(
                    setting.kind === 'number'
                      ? Number(event.target.value)
                      : event.target.value,
                  )
                }
                className={field}
              />
              {setting.kind === 'number' && setting.unit}
            </label>
          }
        />
      );
    case 'colour':
      // A menu holding the colour as a swatch that opens the system's
      // colour picker, and as its code, which can be typed.
      return (
        <SelectMenu
          {...menu}
          value=""
          choices={[]}
          onChange={() => {}}
          field={
            <ColourField
              label={setting.label}
              value={String(value)}
              disabled={readOnly}
              onChange={onChange}
            />
          }
        />
      );
    case 'file':
      // The file chosen, ticked, and an item to choose another.
      return (
        <>
          <SelectMenu
            {...menu}
            value={String(value)}
            choices={[
              ...(value
                ? [[String(value), String(value)] as [string, string]]
                : []),
              ...(readOnly
                ? []
                : [[chooseFile, 'Choose File…'] as [string, string]]),
            ]}
            onChange={(chosen) => {
              if (chosen === chooseFile) picker.current?.click();
            }}
          />
          <input
            ref={picker}
            type="file"
            hidden
            accept={setting.accept}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen) {
                onFile(chosen);
                onChange(chosen.name);
              }
              event.target.value = '';
            }}
          />
        </>
      );
    default:
      return null;
  }
}

/**
 * A language this Mac can work in (see MacChoiceSetting): its automatic
 * choice first, if it has one, then the Mac's list, or a downloaded
 * engine's own, the person's own languages first. With none chosen and
 * one to be, it takes the person's own as soon as the list is known; a
 * choice the list doesn't have is let go the same way, so the bar never
 * shows one main would refuse. For an engine whose languages are
 * downloaded one by one, "Add Language…" ends the list: it opens the
 * sheet of the engine's languages, and the choice stays as it was.
 */
function MacChoiceMenu({
  menu,
  setting,
  list,
  adds,
  toolId,
  value,
  readOnly,
  resetChoice,
  onChange,
}: {
  menu: Omit<
    Parameters<typeof SelectMenu>[0],
    'value' | 'choices' | 'onChange'
  >;
  setting: MacChoiceSetting;
  /** Its languages (see useLanguageChoices); undefined while not known. */
  list: readonly string[] | undefined;
  /** The engine more can be downloaded for: "Add Language…" ends the
   *  list. */
  adds: Pick<EngineOffer, 'id' | 'area'> | null;
  /** The tool whose page this is. */
  toolId?: string;
  value: string;
  readOnly: boolean;
  resetChoice: [string, string][];
  onChange: (value: string) => void;
}) {
  const preferred = navigator.languages;
  const settled =
    list === undefined ||
    (value === '' ? !!setting.automatic : list.includes(value));
  // The same language without its region where the list has only that
  // ("fr-FR" is "fr" to Whisper), so changing engine keeps it.
  const fitted = value && list ? fitLanguage(list, value) : '';
  const fallback = settled
    ? null
    : list?.includes(fitted)
      ? fitted
      : setting.automatic
        ? ''
        : firstChoice(list ?? [], preferred);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    if (!readOnly && fallback !== null && fallback !== value) {
      change.current(fallback);
    }
  }, [readOnly, fallback, value]);
  return (
    <SelectMenu
      {...menu}
      value={value}
      choices={[
        ...(setting.automatic
          ? [['', setting.automatic] as [string, string]]
          : []),
        ...orderChoices(list ?? [], preferred).map((code): [string, string] => [
          code,
          macChoiceName(setting, code) ?? code,
        ]),
        ...(adds ? [[addChoice, 'Add Language…'] as [string, string]] : []),
        ...resetChoice,
      ]}
      dividerBefore={adds ? addChoice : undefined}
      onChange={(chosen) => {
        if (adds && chosen === addChoice) addLanguage(adds, toolId);
        else onChange(chosen);
      }}
    />
  );
}

/** A language menu's "Add Language…": a value no language code can be. */
const addChoice = '\u0000add-language';

/**
 * Which engine the tool runs on (see EngineSetting): one row per engine,
 * with what it would take on the right; macOS's greyed where it can't run
 * here. Choosing one that must be downloaded first opens the download
 * sheet (a toolkit's, Settings › Toolkits), and the choice stays as it was
 * until it is downloaded, when the tool switches to it. The row ticked is
 * the engine that will run, even when none was chosen.
 */
function EngineMenu({
  menu,
  engine,
  offers,
  toolId,
  resetChoice,
  onChange,
}: {
  menu: Omit<
    Parameters<typeof SelectMenu>[0],
    'value' | 'choices' | 'onChange'
  >;
  engine: EngineOffer | null;
  offers: readonly EngineOffer[] | null;
  toolId?: string;
  resetChoice: [string, string][];
  onChange: (value: string) => void;
}) {
  const list = offers ?? [];
  return (
    <SelectMenu
      {...menu}
      value={engine?.id ?? ''}
      choices={[
        ...list.map((offer): [string, string, string] => [
          offer.id,
          offer.name,
          offerState(offer),
        ]),
        [manageChoice, 'Manage Engines…'],
        ...resetChoice,
      ]}
      unavailable={
        new Set(
          list.filter((offer) => !canChoose(offer)).map((offer) => offer.id),
        )
      }
      dividerBefore={manageChoice}
      onChange={(chosen) => {
        const offer = list.find((one) => one.id === chosen);
        if (chosen === manageChoice) manageEngines();
        // A download comes first: its sheet, or where its toolkit is.
        else if (offer && !offer.ready) {
          if (partsEngine(offer.area, offer.id)) {
            openEngineSheet({ area: offer.area, id: offer.id, toolId });
          } else openSettings('toolkits');
        } else onChange(chosen);
      }}
    />
  );
}

/** The Engine menu's "Manage Engines…": a value no engine's id can be. */
const manageChoice = '\u0000manage';

/** The file menu's "Choose File…": a value no file name can be. */
const chooseFile = '\u0000choose';

/** "Reset to Defaults" in a menu of choices: a value no choice can be. */
const resetDefaults = '\u0000reset';

const tens = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10];

/**
 * A time option's field: shows "1:05.25", and is typed into the same way
 * (or as plain seconds). What is typed is kept once it is left or Enter is
 * pressed, if it is a time; Escape puts back what it was.
 */
function TimeField({
  label,
  seconds,
  disabled,
  onChange,
}: {
  label: string;
  seconds: number;
  disabled: boolean;
  onChange: (seconds: number) => void;
}) {
  // What is typed, while it is being typed; else the value, as a time.
  const [typed, setTyped] = useState<string | null>(null);
  const latest = useRef<string | null>(null);
  const type = (text: string | null) => {
    latest.current = text;
    setTyped(text);
  };
  const change = useRef(onChange);
  change.current = onChange;
  const commit = () => {
    const parsed = latest.current === null ? null : parseClock(latest.current);
    if (parsed !== null) change.current(parsed);
    return parsed;
  };
  const invalid = typed !== null && parseClock(typed) === null;
  // A press outside closes the menu before the field hears it is left:
  // what was typed is kept then too. The field then shows the value, which
  // may be another: a time past the video's end is fitted to it, and what
  // was typed would count as still to be taken.
  useDraft(typed !== null && !invalid && typed !== clock(seconds), () => {
    commit();
    type(null);
  });
  return (
    <input
      type="text"
      inputMode="decimal"
      spellCheck={false}
      disabled={disabled}
      aria-label={label}
      aria-invalid={invalid}
      title="Minutes:seconds, as 1:05.25, or seconds"
      value={typed ?? clock(seconds)}
      onFocus={(event) => {
        type(clock(seconds));
        event.currentTarget.select();
      }}
      onChange={(event) => type(event.target.value)}
      onBlur={() => {
        commit();
        type(null);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          // ⌘↵ keeps what was typed and goes on to run the tool.
          if (!event.metaKey) event.preventDefault();
          const parsed = commit();
          if (parsed !== null) type(clock(parsed));
        } else if (event.key === 'Escape') {
          type(null);
        }
      }}
      className={`${field} tabular-nums aria-invalid:ring-2 aria-invalid:ring-brand/50`}
    />
  );
}

/**
 * A colour option's field: a swatch that opens the system's colour picker,
 * and the colour's code beside it, which can be typed ("#2F6FEB"). A code
 * is kept once it is a whole colour; Escape puts back what it was.
 */
function ColourField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  // What is typed, while it is being typed; else the value.
  const [typed, setTyped] = useState<string | null>(null);
  const shown = value.toUpperCase();
  const invalid = typed !== null && !isHexColour(typed);
  return (
    <div className="flex min-w-48 items-center gap-1.5 p-[3px]">
      <input
        type="color"
        disabled={disabled}
        aria-label={`${label} Picker`}
        value={isHexColour(value) ? value.toLowerCase() : '#000000'}
        onChange={(event) => {
          setTyped(null);
          onChange(event.target.value.toLowerCase());
        }}
        className="h-[26px] w-9 shrink-0 rounded-[7px] border-0 bg-transparent p-0"
      />
      <input
        type="text"
        spellCheck={false}
        maxLength={7}
        disabled={disabled}
        aria-label={label}
        aria-invalid={invalid}
        value={typed ?? shown}
        onChange={(event) => {
          const text = event.target.value.trim();
          const code = text.startsWith('#') ? text : `#${text}`;
          setTyped(text);
          if (isHexColour(code)) onChange(code.toLowerCase());
        }}
        onBlur={() => setTyped(null)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setTyped(null);
        }}
        className={`${field} font-mono uppercase tabular-nums aria-invalid:ring-2 aria-invalid:ring-brand/50`}
      />
    </div>
  );
}
