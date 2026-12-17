import { useState } from 'react';

import {
  type EngineDownload,
  type EngineFamily,
  type MacosEngineRow,
  ROLE_WORDS,
  downloadLine,
  downloadPercent,
  enginesOnDisk,
  familyAction,
  familyDownload,
  familyState,
  familyUpdate,
  isGoing,
} from 'offlane-core/shared/engineDownloads';
import { engineSize, shortReason } from 'offlane-core/shared/engines';
import {
  ACTION_TITLES,
  type ReasonAction,
  isSettingsAction,
} from 'offlane-core/shared/helper/reasons';
import {
  ArrowDownToLine,
  ChevronRight,
  CircleAlert,
} from '../components/icons';
import { ProgressBar } from '../components/ProgressBar';
import { Section } from '../components/settingsParts';
import { installedLine } from '../components/Toolkits';
import { setSettingsGroup } from '../settingsModal';
import { goButton, smallButton } from '../toolkit/styles';
import { useToolkit } from '../toolkits';
import {
  cancelEngineDownload,
  openDownloadSheet,
  openEngineSheet,
  openLanguageSheet,
  removeEnginePart,
  updateEngineFamily,
  useEngineDownloads,
} from './downloads';
import { ENGINES } from '../settings/searchGroups';

// Settings › Engines: what each tool can run on, one row per engine:
// macOS's own, each downloaded engine with what it holds, and the Media
// toolkit. A row opens to its files, with their versions and licences.
// Downloads go through the sheet (an engine whose languages come one by
// one adds them through its language sheet first); Remove asks once more;
// an update is offered, never made by itself.

/** A destructive action's final button. */
const dangerButton = goButton.replace('bg-ink', 'bg-brand');

/** Why engines exist, said above them. */
const enginesIntro =
  'Tools run on macOS’s own engines where this Mac has them. A downloaded engine is another way to run them: it’s fetched once, checked against a known fingerprint, and kept on this Mac. Nothing you work on is sent anywhere.';

export function EnginesSettings() {
  const view = useEngineDownloads();
  if (!view) return null;
  const media = <MediaRow />;
  return (
    <Section
      title={ENGINES.name}
      anchor={ENGINES.id}
      intro={enginesIntro}
      footer={
        <p className="text-right text-[12px] text-ink-soft" data-engines-total>
          Total on disk:{' '}
          <span className="font-medium text-ink tabular-nums">
            {engineSize(enginesOnDisk(view.families))}
          </span>
        </p>
      }
    >
      <MacosRow row={view.macos} />
      {view.families.map((family) => (
        <FamilyRow key={family.id} family={family} downloads={view.downloads} />
      ))}
      {media}
    </Section>
  );
}

/** A row's name, what it is for, and where it stands. */
function Heading({
  name,
  tools,
  state,
}: {
  name: string;
  tools: readonly string[];
  state: string;
}) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-[13px] font-medium text-ink">{name}</p>
      {tools.length > 0 && (
        <p className="text-xs text-ink-soft">For {tools.join(', ')}</p>
      )}
      <p className="text-xs text-ink-soft">{state}</p>
    </div>
  );
}

/** macOS's own engine: ready, or which tools it can't run and why, with
 *  the pane of System Settings that changes that. */
function MacosRow({ row }: { row: MacosEngineRow }) {
  const shown = row.blocked.filter(
    ({ reason }) => reason.code !== 'checking' && reason.code !== 'unknown',
  );
  const checking = row.blocked.length > shown.length && shown.length === 0;
  const state = checking
    ? 'Checking this Mac…'
    : shown.length === 0
      ? 'Ready'
      : shown
          .map(
            ({ tool, area, reason }) => `${tool}: ${shortReason(area, reason)}`,
          )
          .join(' · ');
  const actions = [
    ...new Set(
      shown.flatMap(({ reason }) =>
        reason.action && isSettingsAction(reason.action) ? [reason.action] : [],
      ),
    ),
  ];
  return (
    <div className="flex items-center gap-3" data-engine-row="macos">
      <span aria-hidden className="size-6 shrink-0" />
      <Heading name="macOS" tools={row.tools} state={state} />
      <span className="flex shrink-0 items-center gap-1">
        {actions.map((action) => (
          <SettingsButton key={action} action={action} />
        ))}
      </span>
    </div>
  );
}

/** Opens the pane of System Settings a reason names, held while main
 *  does it. */
function SettingsButton({ action }: { action: ReasonAction }) {
  const [pressed, setPressed] = useState(false);
  return (
    <button
      type="button"
      aria-disabled={pressed}
      onClick={() => {
        if (pressed || !isSettingsAction(action)) return;
        setPressed(true);
        window.mac
          .openSettings(action)
          .catch((error: unknown) => console.warn(`${action} failed:`, error))
          .finally(() => setPressed(false));
      }}
      className={`${smallButton} aria-disabled:opacity-40`}
    >
      {ACTION_TITLES[action]}
    </button>
  );
}

/** A downloaded engine's program and what it runs. */
function FamilyRow({
  family,
  downloads,
}: {
  family: EngineFamily;
  downloads: Readonly<Record<string, EngineDownload>>;
}) {
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const going = isGoing(family.download);
  const update = familyUpdate(family);
  // The download under way, to stop it.
  const downloading = familyDownload(family, downloads);
  // What it offers beside Remove: its languages, or to download an engine
  // not on this Mac.
  const action = familyAction(family);
  const installed = family.parts.length > 0;
  const program = family.parts.find((part) => part.role === 'program');

  const act = async (action: () => Promise<string | null>) => {
    setError('');
    setRemoving(null);
    setError((await action()) ?? '');
  };
  const failed =
    error ||
    (family.download?.state === 'error' ? family.download.message : '');

  return (
    <div className="flex flex-col gap-2" data-engine-row={family.id}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${family.name}, its files`}
          disabled={!installed && !action}
          onClick={() => setOpen(!open)}
          className="grid size-6 shrink-0 place-items-center self-start rounded-md text-ink-faint hover:bg-ink/5 hover:text-ink disabled:opacity-0"
        >
          <ChevronRight
            size={14}
            className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
          />
        </button>
        <Heading
          name={family.name}
          tools={family.tools}
          state={familyState(family)}
        />
        <span className="w-16 shrink-0 text-right text-xs text-ink-soft tabular-nums">
          {installed ? engineSize(family.bytes) : '—'}
        </span>
        <span className="flex w-44 shrink-0 items-center justify-end gap-1">
          {going ? (
            downloading && (
              <button
                type="button"
                onClick={() =>
                  void act(() =>
                    cancelEngineDownload(
                      downloading.area,
                      downloading.id,
                      downloading.language,
                    ),
                  )
                }
                className={smallButton}
              >
                Cancel
              </button>
            )
          ) : (
            <>
              {installed && program && (
                <button
                  type="button"
                  onClick={() => setRemoving(program.id)}
                  className={smallButton}
                >
                  Remove
                </button>
              )}
              {update ? (
                <button
                  type="button"
                  onClick={() => void act(() => updateEngineFamily(family.id))}
                  className={goButton}
                >
                  <ArrowDownToLine size={13} />
                  Update
                </button>
              ) : (
                action && (
                  <button
                    type="button"
                    onClick={() =>
                      action.kind === 'languages'
                        ? openLanguageSheet({
                            area: action.area,
                            id: action.id,
                          })
                        : void openDownloadSheet({
                            area: action.area,
                            id: action.id,
                          })
                    }
                    className={installed ? smallButton : goButton}
                  >
                    {action.kind === 'languages' ? action.words : 'Download…'}
                  </button>
                )
              )}
            </>
          )}
        </span>
      </div>
      {going && family.download && (
        <div className="flex flex-col gap-1 pl-9">
          <ProgressBar
            label={`Downloading ${family.name}`}
            value={downloadPercent(family.download)}
          />
          <p className="text-xs text-ink-soft tabular-nums">
            {downloadLine(family.download)}
          </p>
        </div>
      )}
      {update && !going && (
        <p className="pl-9 text-xs text-ink-soft">
          Update: {update.changes} · {engineSize(update.bytes)}
        </p>
      )}
      {removing && (
        <ConfirmRemove
          what={
            removing === program?.id
              ? `${family.name} and everything it runs`
              : (family.parts.find((part) => part.id === removing)?.name ??
                'it')
          }
          onCancel={() => setRemoving(null)}
          onRemove={() => void act(() => removeEnginePart(removing))}
        />
      )}
      {failed && !going && (
        <p role="status" className="flex gap-1.5 pl-9 text-xs text-ink">
          <CircleAlert size={13} className="mt-px shrink-0 text-brand" />
          {failed}
        </p>
      )}
      {open && (
        <Files
          family={family}
          busy={going}
          onRemove={(id) => setRemoving(id)}
        />
      )}
    </div>
  );
}

/** Asked before anything is removed, saying what goes. */
function ConfirmRemove({
  what,
  onCancel,
  onRemove,
}: {
  what: string;
  onCancel: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Remove"
      className="ml-9 flex items-center gap-2 rounded-lg bg-group/70 px-3 py-2 text-xs text-ink-soft"
    >
      <p className="min-w-0 flex-1">
        Remove {what} from this Mac? Tools using it go back to macOS’s engine.
      </p>
      <button type="button" onClick={onCancel} className={smallButton}>
        Cancel
      </button>
      <button type="button" onClick={onRemove} className={dangerButton}>
        Remove
      </button>
    </div>
  );
}

/** A row opened: each file installed, as the sheet listed it, then each
 *  engine it could still download. */
function Files({
  family,
  busy,
  onRemove,
}: {
  family: EngineFamily;
  busy: boolean;
  onRemove: (id: string) => void;
}) {
  const missing = family.offered
    ? family.engines.filter((engine) => !engine.ready)
    : [];
  return (
    <ul className="ml-9 flex flex-col rounded-lg bg-group/50 px-3 py-1 text-xs [&>li+li]:border-t [&>li+li]:border-rule">
      {family.parts.map((part) => (
        <li key={part.id} className="flex items-center gap-3 py-1.5">
          <span className="min-w-0 flex-1">
            <span className="font-medium text-ink">{part.name}</span>{' '}
            <span className="text-ink-soft">
              {part.installedVersion} · {ROLE_WORDS[part.role]} ·{' '}
            </span>
            <a
              href={part.licence.url}
              target="_blank"
              rel="noreferrer"
              className="text-ink underline decoration-ink-faint underline-offset-2 hover:decoration-ink"
            >
              {part.licence.name}
            </a>
            <span className="text-ink-soft"> · {part.madeBy}</span>
          </span>
          <span className="shrink-0 text-ink-soft tabular-nums">
            {engineSize(part.onDisk || part.bytes)}
          </span>
          {part.role !== 'program' && !busy && (
            <button
              type="button"
              aria-label={`Remove ${part.name}`}
              onClick={() => onRemove(part.id)}
              className={smallButton}
            >
              Remove
            </button>
          )}
        </li>
      ))}
      {!busy &&
        missing.map((engine) => (
          <li key={engine.id} className="flex items-center gap-3 py-1.5">
            <span className="min-w-0 flex-1 text-ink-soft">
              {engine.name} · not downloaded
            </span>
            <button
              type="button"
              aria-label={`Download ${engine.name}…`}
              onClick={() =>
                openEngineSheet({ area: engine.area, id: engine.id })
              }
              className={smallButton}
            >
              Download…
            </button>
          </li>
        ))}
    </ul>
  );
}

/** The Media toolkit, which the media tools' FFmpeg engine comes in: as
 *  Settings › Toolkits shows it, with the way there. */
function MediaRow() {
  const toolkit = useToolkit('media');
  if (!toolkit) return null;
  const state = toolkit.installed
    ? installedLine(toolkit)
    : toolkit.offers.length > 0
      ? 'Not installed'
      : 'Not offered for this Mac yet';
  return (
    <div className="flex items-center gap-3" data-engine-row="media">
      <span aria-hidden className="size-6 shrink-0" />
      <Heading
        name="Media Toolkit (FFmpeg)"
        tools={['the media tools']}
        state={state}
      />
      <span className="w-16 shrink-0 text-right text-xs text-ink-soft tabular-nums">
        {toolkit.installed?.size ? engineSize(toolkit.installed.size) : '—'}
      </span>
      <span className="flex w-44 shrink-0 justify-end">
        <button
          type="button"
          onClick={() => setSettingsGroup('toolkits')}
          className={smallButton}
        >
          Show in Toolkits
        </button>
      </span>
    </div>
  );
}
