import { type ReactNode, useEffect, useRef, useState } from 'react';

import type {
  StorageGroup,
  StorageItem,
  StorageItemId,
  StorageReport,
} from 'offlane-core/shared/storage';
import type { BrowserChoice, Settings } from 'offlane-core/shared/types';
import { brand, officialBuild } from 'offlane-core/shared/brand';
import { versionWords } from '../../shared/buildCommit';
import { changelog } from '../changelog';
import { appSettingChanges, settingsChanged } from '../usage/track';
import { formatBytes } from '../downloads';
import { chooseSaveFolder, withSaveFolder } from '../settings/saveFolder';
import { SaveFolderNote } from '../settings/SaveFolderNote';
import { useToolkits } from '../toolkits';
import {
  closeSettings,
  groupToShow,
  setSettingsGroup,
  showSettingsSectionSoon,
  useSettingsModal,
} from '../settingsModal';
import {
  type AppIcon,
  AudioWaveform,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  Gauge,
  Info,
  LayoutGrid,
  Link2,
  Lock,
  MessageSquareText,
  Power,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Tag,
  User,
  WandSparkles,
  X,
} from './icons';
import { brandGoButton, goButton } from '../toolkit/styles';
import { Row, Section, softButton, Switch } from './settingsParts';
import { isMac } from './keys';
import { LauncherSettings } from './LauncherSettings';
import { MeetingNotesSettings } from './MeetingNotesSettings';
import { EnginesSettings } from '../engines/EnginesSettings';
import { Account } from '../settings/account/Account';
import { useAccount } from '../settings/account/useAccount';
import { ACCOUNT_GROUP, hasAccountEntry } from '../settings/account/view';
import { Background } from '../settings/background/Background';
import { FOLDER_GROUP } from '../settings/folder/group';
import { OfflaneFolder } from '../settings/folder/OfflaneFolder';
import { folderTrace } from '../settings/folder/trace';
import { ConnectedApps } from '../settings/connectedApps/ConnectedApps';
import { KeysAndNames } from '../settings/keys/KeysAndNames';
import { KEYS_GROUP } from '../settings/keys/group';
import {
  LAUNCHER_GROUP,
  LAUNCHER_SEARCH_GROUP,
} from '../settings/launcher/group';
import {
  byRank,
  missed,
  searchDrawn,
  type SearchGroup,
} from '../settings/search';
import { holdTab } from '../focusTrap';
import {
  ABOUT,
  ABOUT_SEARCH,
  ACCOUNT_SEARCH,
  BACKGROUND_SEARCH,
  CHANGELOG_SEARCH,
  CONNECTED_APPS_SEARCH,
  DOWNLOADS,
  ENGINES_SEARCH,
  ERASE_ALL,
  FOLDER_SEARCH,
  KEYS_SEARCH,
  NETWORK,
  NEWEST_RELEASE,
  ON_THIS_COMPUTER,
  PREFERENCES_SEARCH,
  PRIVACY_SEARCH,
  SHORTCUTS_SEARCH,
  shortcutsAnchor,
  STORAGE_SEARCH,
  storageAnchor,
  SUPPORT_SEARCH,
  TOOLKITS,
  TOOLKITS_SEARCH,
  TWEAKS_SEARCH,
  UPDATES_SEARCH,
  VERSIONS,
} from '../settings/searchGroups';
import { GroupLink } from '../settings/GroupLink';
import { Privacy } from '../settings/privacy/Privacy';
import { Support } from '../settings/support/Support';
import { Tweaks } from '../settings/tweaks/Tweaks';
import { ToolkitCard, installedLine, toolkitIntro } from './Toolkits';
import { externalIntro, programLine, ytdlpStale } from './ExternalTools';
import {
  chooseYtdlp,
  forgetChosenYtdlp,
  rescanExternalTools,
  setExternalToolEnabled,
  useExternalTools,
} from '../externalTools';

// Settings, as a popup over the app, built from the app's own pieces: the
// rail's warm wash and brand-tinted selection for the groups, a serif title
// as on every page, and the tool pages' option rows (label, then
// control) with their switches, fields and buttons.

// The tool pages' buttons: a quiet text one, and the one that moves on.
const strongButton = goButton;
/** A destructive action's final button. */
const dangerButton = brandGoButton;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A group: its name and the sections a search finds it by (see
 *  `settings/searchGroups`), and its page. */
type Group = SearchGroup & {
  id: string;
  icon: AppIcon;
  content: () => ReactNode;
};

/** Whether this window has the part named, which draws a section only where
 *  it exists. */
const hasPart = (needs: string) => Boolean(window[needs as keyof Window]);

const navSections: { title: string; groups: Group[] }[] = [
  {
    title: 'Settings',
    groups: [
      {
        id: 'preferences',
        ...PREFERENCES_SEARCH,
        icon: SlidersHorizontal,
        content: () => <Preferences />,
      },
      {
        id: FOLDER_GROUP,
        ...FOLDER_SEARCH,
        icon: FolderOpen,
        content: () => <OfflaneFolder />,
      },
      // Listed only where this build has sign-in: see `matches` below.
      {
        id: ACCOUNT_GROUP,
        ...ACCOUNT_SEARCH,
        icon: User,
        content: () => <Account />,
      },
      {
        id: 'toolkits',
        ...TOOLKITS_SEARCH,
        icon: AudioWaveform,
        content: () => <Toolkits />,
      },
      {
        id: 'engines',
        ...ENGINES_SEARCH,
        icon: Gauge,
        content: () => (
          <>
            <EnginesSettings />
            <MeetingNotesSettings />
          </>
        ),
      },
      {
        id: 'connected-apps',
        ...CONNECTED_APPS_SEARCH,
        icon: Link2,
        content: () => <ConnectedApps />,
      },
      {
        id: 'background',
        ...BACKGROUND_SEARCH,
        icon: Power,
        content: () => <Background />,
      },
      {
        id: 'storage',
        ...STORAGE_SEARCH,
        icon: Folder,
        content: () => <Storage />,
      },
      {
        id: 'privacy',
        ...PRIVACY_SEARCH,
        icon: Lock,
        content: () => <Privacy />,
      },
      {
        id: 'shortcuts',
        ...SHORTCUTS_SEARCH,
        icon: LayoutGrid,
        content: () => <Shortcuts />,
      },
      // The launcher is macOS only: its group shows where it exists.
      ...(window.launcherSettings
        ? [
            {
              id: LAUNCHER_GROUP,
              ...LAUNCHER_SEARCH_GROUP,
              icon: Search,
              content: () => <LauncherSettings />,
            },
          ]
        : []),
      {
        id: 'tweaks',
        ...TWEAKS_SEARCH,
        icon: WandSparkles,
        content: () => <Tweaks />,
      },
      // The launcher's short names and hotkeys, where there is a launcher.
      ...(window.launcherKeys
        ? [
            {
              id: KEYS_GROUP,
              ...KEYS_SEARCH,
              icon: Tag,
              content: () => <KeysAndNames />,
            },
          ]
        : []),
    ],
  },
  {
    title: 'About',
    groups: [
      {
        id: 'about',
        ...ABOUT_SEARCH,
        icon: Info,
        content: () => <AboutOfflane />,
      },
      {
        id: 'support',
        ...SUPPORT_SEARCH,
        icon: MessageSquareText,
        content: () => <Support />,
      },
      {
        id: 'updates',
        ...UPDATES_SEARCH,
        icon: RefreshCw,
        content: () => <Updates />,
      },
      {
        id: 'changelog',
        ...CHANGELOG_SEARCH,
        icon: FileText,
        content: () => <Changelog />,
      },
    ],
  },
];

/** App settings in a popup, shown while the settings store says so. */
export function SettingsModal() {
  const { open, group: current } = useSettingsModal();
  // Account is a group only where this build has sign-in. Elsewhere it is
  // not listed, not found by a search, and a link to it lands on the first
  // group, as a link to any group that doesn't exist does.
  const hasAccount = hasAccountEntry(useAccount().state);
  const [query, setQuery] = useState('');

  // Esc closes it, as it does Quick Search. Tab stays inside it, as it is
  // modal: the window behind it can't be reached until it closes.
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSettings();
      else if (dialog.current) {
        holdTab(event, dialog.current, document.activeElement);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Each opening starts with an empty search.
  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const found = (group: Group) =>
    group.id !== ACCOUNT_GROUP || hasAccount
      ? searchDrawn(group, query, hasPart)
      : missed;
  const matches = (group: Group) => found(group).found;
  // Each part of the list's groups a search found, closest first, so
  // "clipboard" lists Launcher, found by its Clipboard History heading,
  // before Storage, found by an item's name.
  const listedIn = (groupsOf: readonly Group[]) =>
    byRank(groupsOf.filter(matches), found);
  const shown = navSections.flatMap((part) => listedIn(part.groups));
  // While searching, show the chosen group if it matches, else the first
  // group listed that does.
  const showing = groupToShow(
    current,
    shown.map(({ id }) => id),
  );
  const group = shown.find(({ id }) => id === showing) ?? null;
  // The section the search found the group shown by, if it was one.
  const foundSection = group ? found(group).section : null;

  // A search that comes to find the group shown by one of its sections
  // brings that section into view once the person stops typing for a
  // moment, so the page doesn't jump on each key; then not again while it
  // goes on finding the same. The search field keeps the focus.
  const brought = useRef<string | null>(null);
  useEffect(() => {
    // Closed, or finding nothing in particular, the next find is new.
    if (!open || showing === null || foundSection === null) {
      brought.current = null;
      return undefined;
    }
    const found = `${showing} ${foundSection}`;
    if (brought.current === found) return undefined;
    return showSettingsSectionSoon(foundSection, () => {
      brought.current = found;
    });
    // Each key the person types starts the wait again.
  }, [open, showing, foundSection, query]);

  // Noted for the Offlane folder's trace, which is off unless asked for:
  // Settings opening and closing, and each group it shows, so a folder
  // screen that goes can be lined up with what Settings did then.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    folderTrace(open ? 'settings.open' : 'settings.close');
  }, [open]);
  useEffect(() => {
    if (open && showing !== null) folderTrace('settings.group', showing);
  }, [open, showing]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-30 grid place-items-center bg-scrim px-12 pt-16 pb-12"
      // Only a press outside the popup closes it, as with Quick Search.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSettings();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal
        aria-label="Settings"
        className="flex h-full max-h-200 w-full max-w-260 flex-col overflow-hidden rounded-2xl bg-canvas/90 shadow-popup backdrop-blur-2xl backdrop-saturate-150"
      >
        {/* The modal's own title bar, across both columns. */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-rule pr-3 pl-5.5">
          <h2 className="text-[16px] font-medium">Settings</h2>
          <button
            type="button"
            aria-label="Close settings"
            title="Close (Esc)"
            onClick={closeSettings}
            className="grid size-8 place-items-center rounded-full text-ink hover:bg-group"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <nav
            aria-label="Settings groups"
            className="flex w-55 shrink-0 scroll-py-1 flex-col overflow-y-auto border-r border-rule pt-4 pr-4 pb-4 pl-5.5"
          >
            {/* A boxed field: hairline outline, rounded corners. Its focus ring
                is round the box, with the icon in it. */}
            <label className="flex h-7 shrink-0 items-center gap-3.5 rounded-lg border border-rule bg-canvas/60 px-2.5 text-ink-soft has-[input:focus-visible]:focus-ring">
              <Search size={16} className="shrink-0" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search"
                aria-label="Search settings"
                className="min-w-0 flex-1 bg-transparent text-[14.5px] text-ink caret-accent outline-none select-text placeholder:text-ink-faint"
              />
            </label>

            {navSections.map((section) => {
              const listed = listedIn(section.groups);
              if (listed.length === 0) return null;
              return (
                <div key={section.title} className="pt-6">
                  <p className="pb-3 text-[13px] leading-4 text-ink-soft">
                    {section.title}
                  </p>
                  <ul className="flex flex-col gap-px">
                    {listed.map((listedGroup) => {
                      const { id, name, icon } = listedGroup;
                      const { section, label, heading } = found(listedGroup);
                      return (
                        <li key={id}>
                          <GroupLink
                            name={name}
                            icon={icon}
                            label={label}
                            heading={heading}
                            active={id === group?.id}
                            // Chosen while a search found it by a section,
                            // it opens there.
                            onChoose={() =>
                              setSettingsGroup(id, section ?? undefined)
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            {shown.length === 0 && (
              <p className="pt-6 text-[14.5px] text-ink-soft">No Results</p>
            )}
          </nav>

          {/* Keyed, so each group starts with its own fresh state. */}
          <div
            key={group?.id}
            className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-5 pb-8"
          >
            {group ? (
              group.content()
            ) : (
              <p className="text-[14.5px] text-ink-soft">
                No settings match “{query.trim()}”.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A question asked before a step that can't be undone, inside its panel. */
function Confirm({
  children,
  action,
  danger = false,
  onConfirm,
  onCancel,
}: {
  children: ReactNode;
  action: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="rounded-lg bg-group/70 px-3 py-2.5 text-xs text-ink-soft">
      <p>{children}</p>
      <div className="flex justify-end gap-1 pt-2">
        <button type="button" onClick={onCancel} className={softButton}>
          Not Now
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={danger ? dangerButton : strongButton}
        >
          {action}
        </button>
      </div>
    </div>
  );
}

/** The tool pages' select: the value and a chevron over a native menu. */
function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    // The list itself can't be seen, so its ring is drawn round its words.
    <label className="relative flex min-w-0 items-center gap-1.5 rounded-md pr-1 text-[13px] text-ink has-[:focus-visible]:focus-ring">
      <span className="truncate">{value}</span>
      <ChevronRight size={13} className="shrink-0 rotate-90 text-ink-soft" />
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 opacity-0"
      >
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

/** A text field saved on Return or when it loses focus, so a half-typed
 *  proxy isn't rejected on every key. */
function TextField({
  label,
  placeholder,
  value,
  onSave,
}: {
  label: string;
  placeholder: string;
  value: string;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
      onBlur={() => draft !== value && onSave(draft)}
    >
      <input
        type="text"
        aria-label={label}
        value={draft}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        className="h-7 w-52 rounded-lg bg-group px-2.5 text-right text-[13px] select-text placeholder:text-ink-faint"
      />
    </form>
  );
}

const Value = ({ children }: { children: ReactNode }) => (
  <span className="truncate text-xs text-ink-soft">{children}</span>
);

const Footnote = ({ children }: { children: ReactNode }) => (
  <p className="text-xs text-ink-faint">{children}</p>
);

/** The app's version, loaded once per group shown. */
function useAppVersion() {
  const [version, setVersion] = useState('');
  useEffect(() => {
    void window.app.version().then(setVersion);
  }, []);
  return version;
}

/** The commit the app was built from, shortened; '' until known, and for
 *  an app whose build wrote none. */
function useBuildCommit() {
  const [commit, setCommit] = useState('');
  useEffect(() => {
    // Not knowing it leaves the version said alone.
    window.app.commit().then(setCommit, () => {});
  }, []);
  return commit;
}

function Preferences() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [browsers, setBrowsers] = useState<BrowserChoice[]>([]);
  const [error, setError] = useState('');
  /** Why the folder chosen last for Download Folder wasn't taken, said
   *  under that row until the next choice. */
  const [folderRefused, setFolderRefused] = useState('');

  useEffect(() => {
    void window.downloader.getSettings().then(setSettings);
    void window.downloader.browsers().then(setBrowsers);
  }, []);
  // A folder told is one that was taken, from here or from the Offlane
  // Folder pane: a refusal said before it is no longer about the row.
  const showSaveFolder = (words: string) => {
    setFolderRefused('');
    setSettings((now) => withSaveFolder(now, words));
  };
  // The Download Folder line follows the save folder while this is open:
  // the Offlane Folder pane changes it too.
  useEffect(() => window.app.onSaveFolder(showSaveFolder), []);

  if (!settings) return null;

  const save = async (patch: Partial<Settings>) => {
    setError('');
    try {
      setSettings(await window.downloader.updateSettings(patch));
      // Counted for anonymous usage data, for the settings on its list.
      settingsChanged(appSettingChanges(patch));
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  // The folder chosen is told as words, which are shown as they come. One
  // the core refuses, as it does a folder that isn't the person's own, is
  // said under the row itself, which keeps the old folder: at the foot of
  // the Network section, far below, it wasn't seen. It goes at the next
  // choice.
  const chooseFolder = async () => {
    setError('');
    setFolderRefused('');
    try {
      await chooseSaveFolder(
        window.downloader.chooseDownloadDir,
        showSaveFolder,
      );
    } catch (failure) {
      setFolderRefused(errorText(failure));
    }
  };

  return (
    <>
      <Section title={DOWNLOADS.name} anchor={DOWNLOADS.id}>
        <Row
          label="Download Folder"
          note={
            <SaveFolderNote
              words={settings.downloadDir}
              refused={folderRefused}
            />
          }
        >
          {/* Short beside its row's label; VoiceOver hears what it
              changes whole. */}
          <button
            type="button"
            aria-label="Change Download Folder…"
            onClick={chooseFolder}
            className={softButton}
          >
            Change…
          </button>
        </Row>
        <Row label="Simultaneous Downloads">
          <Select
            label="Simultaneous downloads"
            value={String(settings.maxConcurrent)}
            options={['1', '2', '3', '4', '5']}
            onChange={(value) => save({ maxConcurrent: Number(value) })}
          />
        </Row>
        <Row
          label="Prefer Compatible Formats"
          note="H.264 video and AAC audio, which play everywhere."
        >
          <Switch
            label="Prefer compatible formats"
            checked={settings.preferCompatible}
            onChange={(preferCompatible) => save({ preferCompatible })}
          />
        </Row>
        <Row
          label="Embed Metadata"
          note="Title, chapters and other details saved in the file."
        >
          <Switch
            label="Embed metadata"
            checked={settings.embedMetadata}
            onChange={(embedMetadata) => save({ embedMetadata })}
          />
        </Row>
        <Row
          label="Use Sign-ins From"
          note="For sites that only show videos to signed-in people, such as Instagram: downloads use your sign-in from this browser. The app reads its cookies, never your passwords."
        >
          <Select
            label="Use sign-ins from"
            value={
              browsers.find((browser) => browser.id === settings.cookiesBrowser)
                ?.name ?? 'None'
            }
            options={['None', ...browsers.map((browser) => browser.name)]}
            onChange={(name) =>
              save({
                cookiesBrowser:
                  browsers.find((browser) => browser.name === name)?.id ?? '',
              })
            }
          />
        </Row>
      </Section>
      <Section
        title={NETWORK.name}
        anchor={NETWORK.id}
        footer={
          error && (
            <p role="status" className="text-xs text-brand-text">
              {error}
            </p>
          )
        }
      >
        <Row label="Proxy">
          <TextField
            label="Proxy"
            placeholder="socks5://127.0.0.1:1080"
            value={settings.proxy}
            onSave={(proxy) => save({ proxy })}
          />
        </Row>
        <Row label="Speed Limit" note="Such as 500K or 5M a second.">
          <TextField
            label="Speed limit"
            placeholder="Unlimited"
            value={settings.rateLimit}
            onSave={(rateLimit) => save({ rateLimit })}
          />
        </Row>
      </Section>
    </>
  );
}

/**
 * Every toolkit, shown as the tool pages show one that's missing (see
 * ToolkitCard), with Update, Remove and the other builds besides. Tool pages
 * are where toolkits are usually installed, so nothing here is needed first.
 */
function Toolkits() {
  const toolkits = useToolkits();
  if (!toolkits) return null;
  // The ones offered first, then those still to come.
  const sorted = [
    ...toolkits.filter((toolkit) => !toolkit.planned),
    ...toolkits.filter((toolkit) => toolkit.planned),
  ];
  return (
    <>
      <Section
        title={TOOLKITS.name}
        anchor={TOOLKITS.id}
        detail="Installed for every tool that uses them"
        intro={toolkitIntro}
      >
        {sorted.map((toolkit) => (
          <ToolkitCard key={toolkit.id} toolkit={toolkit} manage />
        ))}
      </Section>
      <FoundPrograms />
    </>
  );
}

/**
 * The programs the person installed themselves that were found: only those,
 * and nothing at all when none were. Today that is yt-dlp, with a way to
 * look again or point at another copy, and the switch that turns Download
 * Video on.
 */
function FoundPrograms() {
  const status = useExternalTools();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const found = status?.ytdlp.found;
  if (!status || !found) return null;
  const stale = ytdlpStale(status);

  const act = async (change: () => Promise<string | null>) => {
    setBusy(true);
    setError((await change()) ?? '');
    setBusy(false);
  };

  return (
    <Section
      title="Found on This Computer"
      detail="Programs you installed yourself"
      intro={externalIntro}
      footer={
        error ? (
          <p role="alert" className="text-xs text-brand-text">
            {error}
          </p>
        ) : null
      }
    >
      <Row
        label="yt-dlp"
        note={
          <>
            <span className="break-all">{programLine(found)}</span>
            {stale && <span className="block text-brand-text">{stale}</span>}
          </>
        }
      >
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={busy}
            // Short beside its row's label; VoiceOver hears which program
            // it chooses.
            aria-label={found.chosen ? undefined : 'Choose yt-dlp…'}
            onClick={() =>
              void act(found.chosen ? forgetChosenYtdlp : chooseYtdlp)
            }
            className={softButton}
          >
            {found.chosen ? 'Find on Its Own' : 'Choose…'}
          </button>
          <button
            type="button"
            disabled={busy || status.scanning}
            onClick={() => void act(rescanExternalTools)}
            className={softButton}
          >
            Look Again
          </button>
        </span>
      </Row>
      <Row
        label="Download Video"
        note="Adds the Download Video tool, which runs the yt-dlp above."
      >
        <Switch
          label="Download Video"
          checked={status.ytdlp.enabled}
          disabled={busy}
          onChange={(on) => void act(() => setExternalToolEnabled('ytdlp', on))}
        />
      </Row>
    </Section>
  );
}

// Each group's colour in the bar across the top of Storage.
const groupColors: Record<StorageGroup, string> = {
  'Your Files': 'bg-brand',
  'App Data': 'bg-flow',
  Caches: 'bg-accent',
  'Electron and System': 'bg-ink-faint',
};

const storageGroups = Object.keys(groupColors) as StorageGroup[];

const showLabel = isMac ? 'Show in Finder' : 'Show in Folder';

/**
 * Everything the app keeps on this computer: the files it saved for you,
 * its own data, its caches, and what Electron and the system keep for it,
 * each with its size and where it is, and a way to clear what can be.
 */
function Storage() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [busy, setBusy] = useState<StorageItemId | 'all' | null>(null);
  const [confirming, setConfirming] = useState<StorageItemId | 'all' | null>(
    null,
  );
  const [error, setError] = useState('');

  const measure = () => {
    setError('');
    window.storage
      .report()
      .then(setReport)
      .catch((failure) => setError(errorText(failure)));
  };
  useEffect(measure, []);

  /** Runs an action that answers with a fresh report. */
  const act = async (
    which: StorageItemId | 'all',
    action: () => Promise<StorageReport>,
  ) => {
    setConfirming(null);
    setError('');
    setBusy(which);
    try {
      setReport(await action());
    } catch (failure) {
      setError(errorText(failure));
      measure();
    } finally {
      setBusy(null);
    }
  };

  const clear = (item: StorageItem) => {
    if (item.clear?.confirm && confirming !== item.id) {
      setConfirming(item.id);
      return;
    }
    void act(item.id, () => window.storage.clear(item.id));
  };

  if (!report) {
    return (
      <p className="px-1 text-[13px] text-ink-soft">
        {error || 'Measuring what the app keeps…'}
      </p>
    );
  }

  const byGroup = (group: StorageGroup) =>
    report.items.filter((item) => item.group === group);
  const groupSize = (group: StorageGroup) =>
    byGroup(group).reduce((sum, item) => sum + item.size, 0);

  return (
    <>
      <Section
        title={ON_THIS_COMPUTER.name}
        anchor={ON_THIS_COMPUTER.id}
        detail={`The app’s own data is in ${report.dataFolder}`}
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-end gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[22px] leading-none font-semibold tracking-tight">
                {formatBytes(report.total)}
              </p>
              <p className="truncate pt-1.5 text-xs text-ink-soft">
                Everything the app keeps, by kind.
              </p>
            </div>
            <button
              type="button"
              onClick={measure}
              disabled={busy !== null}
              className={softButton}
            >
              Measure Again
            </button>
          </div>
          {/* One bar, a share per group, in the groups' colours. */}
          <div
            role="img"
            aria-label="Space used by each kind of data"
            className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-group"
          >
            {storageGroups.map((group) => {
              const size = groupSize(group);
              return size > 0 ? (
                <span
                  key={group}
                  title={`${group}: ${formatBytes(size)}`}
                  className={`${groupColors[group]} min-w-1`}
                  style={{ flexGrow: size }}
                />
              ) : null;
            })}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-soft">
            {storageGroups.map((group) => (
              <li key={group} className="flex items-center gap-1.5">
                <span className={`size-2 rounded-full ${groupColors[group]}`} />
                {group} · {formatBytes(groupSize(group))}
              </li>
            ))}
          </ul>
          {error && (
            <p role="status" className="text-xs text-brand-text">
              {error}
            </p>
          )}
        </div>
      </Section>

      {storageGroups.map((group) =>
        byGroup(group).length === 0 ? null : (
          <Section key={group} title={group} anchor={storageAnchor(group)}>
            {byGroup(group).map((item) => (
              <StorageRow
                key={item.id}
                item={item}
                busy={busy === item.id || busy === 'all'}
                disabled={busy !== null}
                confirming={confirming === item.id}
                onClear={() => clear(item)}
                onCancel={() => setConfirming(null)}
              />
            ))}
          </Section>
        ),
      )}

      <Section
        title={ERASE_ALL.name}
        anchor={ERASE_ALL.id}
        footer={
          confirming === 'all' && (
            <Confirm
              action="Erase Everything"
              danger
              onConfirm={() => void act('all', () => window.storage.eraseAll())}
              onCancel={() => setConfirming(null)}
            >
              Toolkits, History, the download list, unfinished downloads, caches
              and settings are all deleted, and the app starts as if new. Files
              you saved stay where they are, but the app stops listing them.
            </Confirm>
          )
        }
      >
        <Row
          label="Start Afresh"
          note="Clears everything above except your saved files."
        >
          <button
            type="button"
            onClick={() => setConfirming('all')}
            disabled={busy !== null}
            className={`${softButton} text-brand-text`}
          >
            {busy === 'all' ? 'Erasing…' : 'Erase…'}
          </button>
        </Row>
      </Section>
    </>
  );
}

function StorageRow({
  item,
  busy,
  disabled,
  confirming,
  onClear,
  onCancel,
}: {
  item: StorageItem;
  busy: boolean;
  disabled: boolean;
  confirming: boolean;
  onClear: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-ink">
            {item.name}
            <span className="font-normal text-ink-faint tabular-nums">
              {' '}
              · {formatBytes(item.size)}
              {item.files !== null &&
                ` · ${item.files} file${item.files === 1 ? '' : 's'}`}
            </span>
          </p>
          <p className="text-xs text-ink-soft">{item.description}</p>
          <p
            title={item.location}
            className="truncate font-mono text-[11px] text-ink-faint select-text"
          >
            {item.location}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {item.revealable && (
            <button
              type="button"
              onClick={() => void window.storage.reveal(item.id)}
              title={showLabel}
              aria-label={`${showLabel}: ${item.name}`}
              className={softButton}
            >
              Show
            </button>
          )}
          {item.clear && (
            <button
              type="button"
              onClick={onClear}
              disabled={disabled || item.size === 0}
              className={softButton}
            >
              {busy ? 'Clearing…' : item.clear.label}
            </button>
          )}
        </div>
      </div>
      {confirming && item.clear?.confirm && (
        <Confirm
          action={item.clear.label.replace('…', '')}
          onConfirm={onClear}
          onCancel={onCancel}
        >
          {item.clear.confirm}
        </Confirm>
      )}
    </div>
  );
}

const mod = isMac ? '⌘' : 'Ctrl';
const shift = isMac ? '⇧' : 'Shift';

/** The app's shortcuts, as handled in AppShell's useShortcuts. Each
 *  shortcut is its keys in order, shown one key to a chip. */
const shortcutGroups: {
  title: string;
  keys: [string, string[]][];
}[] = [
  {
    title: 'Tabs',
    keys: [
      ['New Tab', [mod, 'T']],
      ['Close Tab', [mod, 'W']],
      ['Reopen Closed Tab', [shift, mod, 'T']],
      ['Back', [mod, '[']],
      ['Forward', [mod, ']']],
    ],
  },
  {
    title: 'Go To',
    keys: [
      ['Quick Search', [mod, 'P']],
      ['Home', [mod, 'H']],
      ['History', [mod, 'Y']],
      ['Settings', [mod, ',']],
    ],
  },
  {
    title: 'Window',
    keys: [['Show or Hide the Sidebar', [mod, '\\']]],
  },
];

/**
 * Each group under the usual section heading, then its shortcuts as rows,
 * the keys on the right as separate grey chips.
 */
function Shortcuts() {
  return (
    <>
      {shortcutGroups.map(({ title, keys }) => (
        <Section key={title} title={title} anchor={shortcutsAnchor(title)}>
          {keys.map(([action, combo]) => (
            <Row key={action} label={action}>
              <kbd className="flex shrink-0 gap-1 font-sans">
                {combo.map((key) => (
                  <span
                    key={key}
                    className="grid h-5.5 min-w-5.5 place-items-center rounded-md bg-group px-1.5 text-[11px] font-medium text-ink-soft"
                  >
                    {key}
                  </span>
                ))}
              </kbd>
            </Row>
          ))}
        </Section>
      ))}
    </>
  );
}

/** A link that opens in the browser or mail app (see main/index.ts). */
const ExternalLink = ({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="truncate text-xs text-ink-soft underline-offset-2 hover:underline"
  >
    {children}
  </a>
);

function AboutOfflane() {
  const version = useAppVersion();
  const commit = useBuildCommit();
  const host = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '');

  return (
    <Section
      title={ABOUT.name}
      anchor={ABOUT.id}
      footer={
        <Footnote>
          {brand.productName} is free software under the GPL-3.0-or-later. The{' '}
          {brand.productName} name and logo are trademarks; see{' '}
          <a
            href={brand.trademarkPolicy}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            TRADEMARKS.md
          </a>
          .
        </Footnote>
      }
    >
      <Row label="Version">
        {/* With the commit the app was built from, to tell builds of one
            version apart: selectable, so it can be copied. */}
        <span className="truncate text-xs text-ink-soft select-text">
          {versionWords(version, commit)}
        </span>
      </Row>
      <Row
        label="Build"
        note={
          officialBuild
            ? undefined
            : 'Not built by Offlane. It gets no automatic updates from Offlane.'
        }
      >
        <Value>{officialBuild ? 'Official' : 'Unofficial'}</Value>
      </Row>
      <Row label="Website">
        <ExternalLink href={brand.website}>{host(brand.website)}</ExternalLink>
      </Row>
      <Row label="Support">
        <ExternalLink href={`mailto:${brand.supportEmail}`}>
          {brand.supportEmail}
        </ExternalLink>
      </Row>
      <Row label="Source code">
        <ExternalLink href={brand.sourceCode}>
          {host(brand.sourceCode)}
        </ExternalLink>
      </Row>
    </Section>
  );
}

function Updates() {
  const version = useAppVersion();
  const toolkits = useToolkits() ?? [];
  const external = useExternalTools();

  return (
    <Section
      title={VERSIONS.name}
      anchor={VERSIONS.id}
      footer={
        <Footnote>
          Toolkits update on their own schedule, separately from the app. Add,
          update or remove them in Toolkits. yt-dlp is yours: update it the way
          you installed it.
        </Footnote>
      }
    >
      <Row label="App">
        <Value>{version}</Value>
      </Row>
      {toolkits
        .filter((toolkit) => !toolkit.planned)
        .map((toolkit) => (
          <Row key={toolkit.id} label={`${toolkit.name} Toolkit`}>
            <Value>
              {toolkit.installed ? installedLine(toolkit) : 'Not installed'}
              {toolkit.updateAvailable ? ' · Update available' : ''}
            </Value>
          </Row>
        ))}
      {external?.ytdlp.found && (
        <Row label="yt-dlp (yours)">
          <Value>{external.ytdlp.found.version}</Value>
        </Row>
      )}
    </Section>
  );
}

function Changelog() {
  return (
    <>
      {changelog.map((release, index) => (
        <Section
          key={release.version}
          title={`Version ${release.version}`}
          // A search for what's new opens at the newest release.
          anchor={index === 0 ? NEWEST_RELEASE.id : undefined}
          footer={
            <Footnote>
              Released{' '}
              {
                // Local midnight, so the day doesn't shift with the time zone.
                new Date(`${release.date}T00:00`).toLocaleDateString(
                  undefined,
                  { dateStyle: 'long' },
                )
              }
            </Footnote>
          }
        >
          <ul className="flex flex-col gap-1.5">
            {release.changes.map((change) => (
              <li key={change} className="flex gap-2.5 text-[13px] text-ink">
                <span className="mt-[7px] size-1 shrink-0 rounded-full bg-ink-faint" />
                {change}
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}
