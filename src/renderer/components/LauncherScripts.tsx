import { useEffect, useRef } from 'react';

import type {
  LauncherSettingsApi,
  LauncherSettingsState,
} from 'offlane-core/shared/launcher/types';
import { scriptsSuggestedWords } from '../../shared/launcher/scriptsFolder';
import { Row, Section, softButton } from './settingsParts';
import { LAUNCHER_SCRIPTS } from '../settings/launcher/group';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Settings › Launcher › Script Commands: the folder whose scripts become
 * launcher commands, opened in Finder (made in Offlane's own folder where
 * there is none), chosen in macOS's own dialog, or turned off. Turn Off goes
 * once the folder is off, so the focus it had goes to Choose…, which is how
 * one is had again, rather than to the page.
 */
export function LauncherScripts({
  state,
  api,
  folder,
  onState,
  onError,
}: {
  state: LauncherSettingsState;
  api: LauncherSettingsApi;
  /** The Offlane folder in use, as words from the home folder, and
   *  whether its own scripts folder is the one in use; null where none is,
   *  or while it isn't known. */
  folder: { where: string | null; scriptsInFolder: boolean } | null;
  onState: (next: LauncherSettingsState) => void;
  onError: (text: string) => void;
}) {
  const choose = useRef<HTMLButtonElement>(null);
  /** Turn Off, from its press until the folder is seen to be off: what
   *  had the focus as it was pressed. */
  const turnedOff = useRef<{ from: Element | null } | null>(null);
  const failed = (failure: unknown) => onError(errorText(failure));

  useEffect(() => {
    const after = turnedOff.current;
    if (after === null || state.scriptsFolder !== null) return;
    turnedOff.current = null;
    // Left on Turn Off, now gone, or on the page: Choose… has it. Taken
    // somewhere else meanwhile, it stays there.
    const now = document.activeElement;
    if (
      now === null ||
      now === document.body ||
      !now.isConnected ||
      now === after.from
    ) {
      choose.current?.focus();
    }
  }, [state.scriptsFolder]);

  return (
    <Section title={LAUNCHER_SCRIPTS.name} anchor={LAUNCHER_SCRIPTS.id}>
      <Row
        label="Scripts Folder"
        note={[
          state.scriptsFolder === null
            ? 'Off. Your own scripts in one folder become launcher commands. Open Folder makes one in Offlane’s own folder; or choose one.'
            : `${state.scriptsFolder}: ${
                state.scripts.count === 1
                  ? '1 script'
                  : `${state.scripts.count} scripts`
              } listed. Only files in the folder itself are listed: executable, yours, and changeable by you alone. Each is asked about before it first runs, and again when it changes. Turning this off forgets which you approved.`,
          // Where Choose… opens, with an Offlane folder in use.
          scriptsSuggestedWords(folder?.where ?? null, folder?.scriptsInFolder),
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <button
          type="button"
          onClick={() => api.openScriptsFolder().then(onState, failed)}
          className={softButton}
        >
          Open Folder
        </button>
        <button
          ref={choose}
          type="button"
          // Read with the folder it chooses: Settings has another Choose…
          // for a folder.
          aria-label="Choose Scripts Folder…"
          onClick={() => api.chooseScriptsFolder().then(onState, failed)}
          className={softButton}
        >
          Choose…
        </button>
        {state.scriptsFolder !== null && (
          <button
            type="button"
            onClick={() => {
              // Marked before it is asked: Settings may hear the folder is
              // off from its own reload before Turn Off answers.
              const asked = { from: document.activeElement };
              turnedOff.current = asked;
              const forget = () => {
                if (turnedOff.current === asked) turnedOff.current = null;
              };
              api.turnOffScripts().then(
                (next) => {
                  if (next.scriptsFolder !== null) forget();
                  onState(next);
                },
                (failure: unknown) => {
                  forget();
                  failed(failure);
                },
              );
            }}
            className={softButton}
          >
            Turn Off
          </button>
        )}
      </Row>
      {state.scripts.problem && (
        <Row
          label={<span className="text-danger">Scripts can’t be listed</span>}
          note={state.scripts.problem}
        />
      )}
    </Section>
  );
}
