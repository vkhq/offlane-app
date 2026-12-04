import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { catalog } from 'offlane-core/shared';
import type { OpenAtLogin } from 'offlane-core/shared/launcher/types';
import {
  type BackgroundAnswer,
  type BackgroundView,
  memoryWords,
} from '../../../shared/background';
import {
  Row,
  Section,
  softButton,
  Switch,
} from '../../components/settingsParts';
import { goButton } from '../../toolkit/styles';
import {
  appsLine,
  downloadsLine,
  jobsLine,
  sinceWords,
  stoppedJobWords,
} from './words';

// Settings › Background: Offlane's background part, which runs the jobs,
// downloads and the launcher, and carries on after the app quits. What it
// is doing, and Stop and Restart, each asked first when jobs would stop;
// and whether it starts when the person logs in.

const toolNames = new Map(
  catalog.map((entry) => [entry.manifest.id, entry.manifest.name]),
);
const toolName = (id: string) => toolNames.get(id);

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** How often what it is doing is asked again while the pane shows. */
const REFRESH_MS = 5000;

/** A destructive action's final button. */
const dangerButton = goButton.replace('bg-ink', 'bg-brand');

/** A question asked before a step that stops work, under the rows. */
function Confirm({
  children,
  action,
  onConfirm,
  onCancel,
}: {
  children: ReactNode;
  action: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="rounded-lg bg-group/70 px-3 py-2.5 text-xs text-ink-soft">
      {children}
      <div className="flex justify-end gap-1 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className={softButton}
          // Cancel is the default: ↵ doesn't stop anything.
          autoFocus
        >
          Cancel
        </button>
        <button type="button" onClick={onConfirm} className={dangerButton}>
          {action}
        </button>
      </div>
    </div>
  );
}

/** What is being asked: Stop (first, or with jobs to stop), or Restart
 *  with jobs to stop. */
type Asking =
  | { what: 'stop'; refused: null }
  | {
      what: 'stop' | 'restart';
      refused: Extract<BackgroundAnswer, { done: false }>;
    };

/**
 * Start at Login: the same setting as the launcher's Open at Login. Shown
 * whichever way the background part runs, as either way something starts
 * at login; in development, turned off, as it can't be had there.
 */
function StartAtLogin() {
  const [state, setState] = useState<OpenAtLogin | null | undefined>();
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () =>
      void window.background
        .startAtLogin()
        .then(setState, (failure: unknown) => setError(errorText(failure)));
    load();
    // Back from System Settings, where Login Items may have changed.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, []);

  if (state === undefined) {
    return error ? (
      <p role="alert" className="text-[13px] text-brand">
        {error}
      </p>
    ) : null;
  }

  const set = async (on: boolean) => {
    setError('');
    try {
      setState(await window.background.setStartAtLogin(on));
    } catch (failure) {
      setError(errorText(failure));
      // How it stands after macOS refused.
      setState(await window.background.startAtLogin().catch(() => state));
    }
  };

  return (
    <Section title="At Login">
      <Row
        label="Start at Login"
        note={
          error ? (
            <span role="alert" className="text-brand">
              {error}
            </span>
          ) : state === null ? (
            'Only in the installed app, not in development.'
          ) : state === 'needs-approval' ? (
            <span className="text-red-600">
              macOS has it turned off. Turn Offlane on in System Settings ›
              General › Login Items.
            </span>
          ) : (
            'Starts Offlane’s background part when you log in, with the launcher ready and no window.'
          )
        }
      >
        {state === 'needs-approval' && (
          <button
            type="button"
            onClick={() =>
              window.background
                .openLoginItems()
                .catch((failure: unknown) => setError(errorText(failure)))
            }
            className={softButton}
          >
            Open Login Items
          </button>
        )}
        <Switch
          label="Start at login"
          checked={state === 'on'}
          disabled={state === null}
          onChange={(on) => void set(on).catch(() => {})}
        />
      </Row>
    </Section>
  );
}

export function Background() {
  // Each a section of its own, spaced as the Settings window spaces them.
  return (
    <>
      <BackgroundPart />
      <StartAtLogin />
    </>
  );
}

/** What the background part is doing, with Stop and Restart. */
function BackgroundPart() {
  const [view, setView] = useState<BackgroundView | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    window.background
      .status()
      .then((now) => {
        setView(now);
        setError('');
      })
      .catch((failure: unknown) => setError(errorText(failure)));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const act = async (what: 'stop' | 'restart', force: boolean) => {
    setAsking(null);
    setError('');
    setBusy(true);
    try {
      const answer =
        what === 'stop'
          ? await window.background.stop(force)
          : await window.background.restart(force);
      if (!answer.done) setAsking({ what, refused: answer });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      load();
    }
  };

  if (!view) {
    return error ? (
      <p role="alert" className="text-[13px] text-brand">
        {error}
      </p>
    ) : null;
  }

  if (view.where === 'in-app') {
    return (
      <Section
        title="Background"
        detail="What Offlane does while its window is closed"
        intro="In this build, Offlane’s background part runs inside the app: quitting Offlane stops its jobs and downloads."
      >
        <Row label="Inside the App" note="Nothing runs after Offlane quits." />
      </Section>
    );
  }

  if (view.where === 'away') {
    return (
      <Section
        title="Background"
        detail="What Offlane does while its window is closed"
        footer={
          <div className="flex justify-end">
            <button type="button" onClick={load} className={softButton}>
              Check Again
            </button>
          </div>
        }
      >
        <Row
          label="Not Reachable"
          note="Offlane’s background part can’t be reached just now. It starts again by itself."
        />
      </Section>
    );
  }

  const refused = asking?.refused ?? null;
  return (
    <Section
      title="Background"
      detail="What Offlane does while its window is closed"
      intro="Offlane’s background part runs your jobs, downloads and the launcher, and keeps going after you quit Offlane."
      footer={
        <div className="flex flex-col gap-2">
          {asking && (
            <Confirm
              action={
                refused
                  ? asking.what === 'stop'
                    ? 'Stop Jobs and Quit'
                    : 'Stop Jobs and Restart'
                  : 'Stop and Quit'
              }
              onConfirm={() =>
                void act(asking.what, refused !== null).catch(() => {})
              }
              onCancel={() => setAsking(null)}
            >
              {refused ? (
                <>
                  <p>{refused.message}</p>
                  <ul className="list-disc pt-1 pl-4">
                    {refused.jobs.map((job, index) => (
                      <li key={index}>{stoppedJobWords(job, toolName)}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>
                  Offlane and its launcher quit too. They start again when you
                  open Offlane.
                </p>
              )}
            </Confirm>
          )}
          <div className="flex items-center gap-2">
            <p role="status" className="flex-1 text-xs text-brand">
              {error}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act('restart', false).catch(() => {})}
              className={softButton}
            >
              Restart
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setAsking({ what: 'stop', refused: null })}
              className={softButton}
            >
              Stop…
            </button>
          </div>
        </div>
      }
    >
      <Row
        label="Running"
        note={`${sinceWords(view.since)} · ${memoryWords(view.memory)} · Version ${view.version}`}
      />
      <Row label="Jobs" note={jobsLine(view.jobs)} />
      <Row label="Downloads" note={downloadsLine(view.downloads)} />
      {view.installs.length > 0 && (
        <Row label="Toolkits and Engines" note={view.installs.join(' · ')} />
      )}
      <Row label="Connected Apps" note={appsLine(view.apps)} />
      {view.doing.length > 0 && (
        <Row label="Also" note={view.doing.join(' · ')} />
      )}
      {view.startedAtLogin && (
        <Row
          label="Started at Login"
          note={
            view.appOpenFailed
              ? 'It couldn’t open Offlane’s launcher. Open Offlane to use it.'
              : 'It opened Offlane’s launcher in the background.'
          }
        />
      )}
    </Section>
  );
}
