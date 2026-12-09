// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Tweaks: the switches that change how the whole Mac behaves,
// each off until the person turns it on, as the main window's page and the
// app's main speak of them. The core keeps them, starts and stops them, and
// says how each stands (`tweaks.list`, `tweaks.set`, and a ping on the
// `tweaks` topic when the list changes); main asks it as the app and opens
// System Settings where a permission is changed. What the pane says of each
// row is decided here.
//
// No Electron, Node or React here: both sides load it.
import {
  expansionSettingsProblem,
  isBundleId,
  MAX_OFF_IN,
} from 'offlane-core/shared/launcher/expansions';
import { formatAccelerator } from 'offlane-core/shared/launcher/hotkey';
import type { FormField, FormValues } from 'offlane-core/shared/launcher/views';
import {
  commandOf,
  MAPPED_BUTTONS,
  readButtonMap,
  shortcutOf,
} from 'offlane-core/shared/tweaks/buttonMapper';
import {
  BUTTON_MAPPER,
  TYPED_EXPANSIONS,
} from 'offlane-core/shared/tweaks/catalog';
import { NEED_LABELS } from 'offlane-core/shared/tweaks/permissions';
import {
  TWEAK_GROUPS,
  TWEAKS_TOPIC,
  type TweakChange,
  type TweakGroup,
  type TweakNeed,
  type TweakRow,
} from 'offlane-core/shared/tweaks/types';

export const TWEAKS_IPC = {
  list: 'tweaks:list',
  set: 'tweaks:set',
  openSettings: 'tweaks:open-settings',
  /** An app chosen in a dialog, for a setting that lists apps. */
  chooseApp: 'tweaks:choose-app',
  /** main → page: the list changed, so the pane asks again. The core's own
   *  topic, passed on under its name. */
  changed: TWEAKS_TOPIC,
} as const;

/** `window.tweaks`: Settings › Tweaks; macOS only. */
export interface TweaksApi {
  /** Every tweak as it is now, in the core's order. */
  list(): Promise<TweakRow[]>;
  /** Turns a tweak on or off, with any of its settings changed; answers the
   *  tweak as it now is. Refused with the core's words. */
  set(change: TweakChange): Promise<TweakRow>;
  /** Opens System Settings where `need` is allowed. */
  openSettings(need: TweakNeed): Promise<void>;
  /** Asks the person to choose an app; null if they didn't. */
  chooseApp(): Promise<ChosenApp | null>;
  /** Calls `cb` whenever the list changes; returns a way to stop. */
  onChanged(cb: () => void): () => void;
}

/** What each group is headed in the pane. */
export const GROUP_TITLES: Readonly<Record<TweakGroup, string>> = {
  everyday: 'Everyday',
  clipboard: 'Clipboard',
  keyboard: 'Keyboard',
  mouse: 'Mouse',
  windows: 'Windows',
  displays: 'Displays',
  sound: 'Sound',
  finder: 'Finder',
};

/** One group of the pane, with its tweaks in the core's order. */
export type TweakSection = {
  group: TweakGroup;
  title: string;
  rows: TweakRow[];
};

const isGroup = (value: unknown): value is TweakGroup =>
  (TWEAK_GROUPS as readonly unknown[]).includes(value);

/**
 * The pane's groups, in their fixed order, each with its tweaks as the core
 * listed them. Groups with none are left out. A tweak of a group this app
 * doesn't know, from a newer core, is shown under Everyday rather than
 * hidden: the person must be able to turn off anything that is on.
 */
export function tweakSections(rows: readonly TweakRow[]): TweakSection[] {
  const byGroup = new Map<TweakGroup, TweakRow[]>();
  for (const row of rows) {
    const group = isGroup(row.group) ? row.group : 'everyday';
    const list = byGroup.get(group) ?? [];
    list.push(row);
    byGroup.set(group, list);
  }
  return TWEAK_GROUPS.filter((group) => byGroup.has(group)).map((group) => ({
    group,
    title: GROUP_TITLES[group],
    rows: byGroup.get(group) ?? [],
  }));
}

/** What a permission is called, or the core's own name for one this app
 *  doesn't know. */
export const needLabel = (need: TweakNeed): string =>
  Object.hasOwn(NEED_LABELS, need) ? NEED_LABELS[need] : need;

/** Names joined as a sentence says them: "A", "A and B", "A, B and C". */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * What a tweak needs from macOS and whether each is allowed now, in one
 * sentence: "Needs Input Monitoring (not allowed) and Accessibility
 * (allowed)." Null for a tweak that needs nothing.
 */
export function needsWords(row: TweakRow): string | null {
  if (row.needs.length === 0) return null;
  const parts = row.needs.map(
    (need) =>
      `${needLabel(need)} (${row.missing.includes(need) ? 'not allowed' : 'allowed'})`,
  );
  return `Needs ${joinWords(parts)}.`;
}

/** The note on a tweak that uses a part of macOS Apple doesn't publish. */
export const PRIVATE_API_NOTE =
  'Uses a part of macOS that Apple doesn’t publish, so a macOS update may stop it working.';

/** The note on a tweak that needs a newer macOS than some Macs have. */
export const macosWords = (row: TweakRow): string | null =>
  row.minMacOS ? `Needs macOS ${row.minMacOS} or later.` : null;

/** How a tweak stands, when there is more to say than its switch shows. */
export type TweakStatus = { text: string; wrong: boolean };

/**
 * What a tweak's row says of how it stands: why it can't be on (macOS too
 * old, or it stopped working and was turned off), or, turned on, what it
 * is waiting for macOS to allow. Null when the switch says it all.
 */
export function tweakStatus(row: TweakRow): TweakStatus | null {
  if (row.error) return { text: row.error, wrong: true };
  if (!row.on || row.running) return null;
  if (row.missing.length > 0) {
    const names = joinWords(row.missing.map(needLabel));
    return {
      text: `Turned on, and waiting for ${names} to be allowed in System Settings.`,
      wrong: true,
    };
  }
  return null;
}

/**
 * The permission Open System Settings goes to: the first the tweak is
 * missing, once the person has turned it on. None while it is off, so
 * nothing is asked of macOS before the person wants the tweak.
 */
export function settingsNeed(row: TweakRow): TweakNeed | null {
  return row.on && row.missing.length > 0 ? row.missing[0] : null;
}

/** The settings of a tweak the pane can show: those it has a control for.
 *  Others are kept by the core as they are. */
export type ShownOption = Extract<
  FormField,
  { kind: 'dropdown' | 'checkbox' | 'tags' | 'text' | 'hotkey' }
>;

/**
 * The settings the pane shows now: those it has a control for, less those
 * that mean nothing as the others stand (Button Mapper's shortcut for a
 * button that doesn't press one, say). A hidden setting is kept by the core
 * as it is, so choosing again brings it back.
 */
export function shownOptions(row: TweakRow): ShownOption[] {
  return (row.options ?? []).filter(
    (field): field is ShownOption =>
      (field.kind === 'dropdown' ||
        field.kind === 'checkbox' ||
        field.kind === 'tags' ||
        field.kind === 'hotkey' ||
        (field.kind === 'text' && !field.secret)) &&
      !buttonPartHidden(row, field.id),
  );
}

/** A setting's value now: the core's, or what the field starts as. */
export function optionValue(
  row: TweakRow,
  field: ShownOption,
): string | boolean {
  const value: FormValues[string] | undefined = Object.hasOwn(
    row.values,
    field.id,
  )
    ? row.values[field.id]
    : undefined;
  if (field.kind === 'checkbox') {
    return typeof value === 'boolean' ? value : field.value;
  }
  return typeof value === 'string' ? value : field.value;
}

/** The change one setting makes: the tweak stays on or off as it is. */
export const optionChange = (
  row: TweakRow,
  field: string,
  value: string | boolean,
): TweakChange => ({ id: row.id, on: row.on, options: { [field]: value } });

/** The change the switch makes. */
export const switchChange = (row: TweakRow, on: boolean): TweakChange => ({
  id: row.id,
  on,
});

/** An app chosen for a setting that lists apps: its bundle id, which the
 *  setting keeps, and its name, to say which was added. Never its path. */
export type ChosenApp = { bundleId: string; name: string };

/** The settings that are lists of apps by bundle id, by tweak: drawn as
 *  apps added with Add App… and taken off with Remove, not typed. */
const APP_LISTS: Readonly<Record<string, readonly string[]>> = {
  [TYPED_EXPANSIONS.id]: ['offIn'],
};

/** Whether a setting is a list of apps by bundle id. */
export const isAppList = (row: TweakRow, field: ShownOption): boolean =>
  field.kind === 'tags' &&
  Object.hasOwn(APP_LISTS, row.id) &&
  APP_LISTS[row.id].includes(field.id);

/** A list setting's items, in order, each once and trimmed. */
export function listItems(value: string): string[] {
  const items: string[] = [];
  for (const part of value.split(',')) {
    const item = part.trim();
    if (item && !items.includes(item)) items.push(item);
  }
  return items;
}

/** A list setting with `item` added at its end, if it isn't there. */
export const withItem = (value: string, item: string): string =>
  listItems([...listItems(value), item].join(',')).join(',');

/** A list setting with `item` taken off. */
export const withoutItem = (value: string, item: string): string =>
  listItems(value)
    .filter((one) => one !== item)
    .join(',');

/**
 * What a list of apps says under its name: that a keyword is expanded in
 * every app but those, and which they are. The terminals have a switch of
 * their own, so are left out here.
 */
export function appListNote(value: string): string {
  const apps = listItems(value);
  if (apps.length === 0) {
    return 'Keywords are expanded in every app. Add an app to keep them as typed there.';
  }
  return `Keywords are kept as typed in ${joinWords(apps)}. Up to ${MAX_OFF_IN} apps.`;
}

/**
 * Why a tweak's settings, with one changed, can't be kept, in the core's
 * own words; null if they can. The pane checks as the person changes one,
 * before the core is asked, which checks again.
 */
export function optionProblem(
  row: TweakRow,
  field: string,
  value: string | boolean,
): string | null {
  if (row.id === BUTTON_MAPPER.id) return buttonPartProblem(field, value);
  if (row.id !== TYPED_EXPANSIONS.id) return null;
  return expansionSettingsProblem({ ...row.values, [field]: value });
}

/** Whether `value` names an app as macOS does, by bundle id. */
export const isAppId = (value: unknown): value is string =>
  typeof value === 'string' && isBundleId(value);

/** A hotkey setting as drawn: "⌃⌥L", or null for none chosen. */
export const hotkeyWords = (value: string): string | null =>
  value ? formatAccelerator(value) : null;

// ---- Button Mapper

/** A button's shortcut or command setting: which button, and which part.
 *  Null for any other setting. */
function buttonPartOf(field: string): {
  button: (typeof MAPPED_BUTTONS)[number];
  part: 'Shortcut' | 'Command';
} | null {
  for (const button of MAPPED_BUTTONS) {
    if (field === `${button.name}Shortcut`) return { button, part: 'Shortcut' };
    if (field === `${button.name}Command`) return { button, part: 'Command' };
  }
  return null;
}

/** What a button is set to do, as kept, or what it starts as. */
function buttonTaskOf(
  row: TweakRow,
  button: (typeof MAPPED_BUTTONS)[number],
): string {
  const value = Object.hasOwn(row.values, button.name)
    ? row.values[button.name]
    : undefined;
  return typeof value === 'string' ? value : button.task;
}

/** Whether a setting is a button's shortcut or command that its button
 *  isn't set to use. */
function buttonPartHidden(row: TweakRow, field: string): boolean {
  if (row.id !== BUTTON_MAPPER.id) return false;
  const of = buttonPartOf(field);
  if (!of) return false;
  const wanted = of.part === 'Shortcut' ? 'shortcut' : 'command';
  return buttonTaskOf(row, of.button) !== wanted;
}

/** Words for a shortcut Offlane can't press. */
export const BAD_SHORTCUT =
  'Offlane can’t press that shortcut. Choose one with ⌘, ⌃ or ⌥ and a letter, digit or named key.';

/** Words for text that isn't a command's link. */
export const BAD_COMMAND =
  'That isn’t a command’s link. In the launcher, select the command and choose ⌘K › Copy Deep Link.';

/** Why a button's shortcut or command can't be used, as the core would read
 *  it; null if it can, or if it is cleared. */
function buttonPartProblem(
  field: string,
  value: string | boolean,
): string | null {
  const of = buttonPartOf(field);
  if (!of || value === '') return null;
  if (of.part === 'Shortcut') return shortcutOf(value) ? null : BAD_SHORTCUT;
  return commandOf(value) ? null : BAD_COMMAND;
}

/**
 * What a setting says under its name, where the pane has more to say than
 * the core's hint: a list of apps says which are in it, and a button set to
 * press a shortcut or run a command says what to give it, and that until
 * then the button is left to the app.
 */
export function optionNote(
  row: TweakRow,
  field: ShownOption,
): string | undefined {
  if (isAppList(row, field))
    return appListNote(String(optionValue(row, field)));
  if (row.id !== BUTTON_MAPPER.id) return field.hint;
  const of = buttonPartOf(field.id);
  if (!of) return field.hint;
  const label = of.button.label;
  const unread = readButtonMap(row.values).unread.includes(field.id);
  if (of.part === 'Shortcut') {
    return unread
      ? `Click and press the shortcut. Until then, the ${label} is left to the app.`
      : `The shortcut the ${label} presses. Click to change it.`;
  }
  return unread
    ? `Paste a command’s link, from ⌘K › Copy Deep Link in the launcher. Until then, the ${label} is left to the app.`
    : `The command the ${label} runs, by its link from ⌘K › Copy Deep Link.`;
}
