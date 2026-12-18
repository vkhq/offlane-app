import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { catalog } from 'offlane-core/shared';
import type {
  ActivityEntry,
  AppKey,
  ConnectedApp,
} from '../../../shared/connectedApps';
import { Row, Section, softButton } from '../../components/settingsParts';
import { brandGoButton, goButton } from '../../toolkit/styles';
import { AddAppSheet } from './AddAppSheet';
import {
  activityWords,
  filesWords,
  lastUsedWords,
  listWords,
  outcomeWords,
  shownApps,
  whenWords,
} from './choices';
import { KeySheet } from './KeySheet';
import { CONNECTED_APPS, RECENT_ACTIVITY } from '../searchGroups';

// Settings › Connected Apps: the AI apps the person lets use Offlane, each
// with what it may do and a way to cut it off, a way to add one, and what
// they did lately. A key is held here only while its sheet shows, and is
// let go of as it closes.

const toolNames = new Map(
  catalog.map((entry) => [entry.manifest.id, entry.manifest.name]),
);
const toolName = (id: string) => toolNames.get(id);

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A destructive action's final button. */
const dangerButton = brandGoButton;

/** A question asked before a step that can't be undone, under its row. */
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
      <p>{children}</p>
      <div className="flex justify-end gap-1 pt-2">
        <button type="button" onClick={onCancel} className={softButton}>
          Not Now
        </button>
        <button type="button" onClick={onConfirm} className={dangerButton}>
          {action}
        </button>
      </div>
    </div>
  );
}

/** What an app may do, in one line under its name. */
function reachLine(app: ConnectedApp): string {
  const tools = app.tools.length === 1 ? '1 tool' : `${app.tools.length} tools`;
  const reach =
    app.folders.length === 0
      ? `${tools}, no folders yet`
      : `${tools} in ${listWords(app.folders)}`;
  return `${lastUsedWords(app)} · ${reach}`;
}

/** One connected app, with New Key and Revoke, each asked first. */
function AppRow({
  app,
  onKey,
  onChanged,
}: {
  app: ConnectedApp;
  onKey: (made: AppKey) => void;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState<'revoke' | 'rotate' | null>(null);
  const [error, setError] = useState('');

  const act = async (what: 'revoke' | 'rotate') => {
    setAsking(null);
    setError('');
    try {
      if (what === 'revoke') await window.connectedApps.revoke(app.id);
      else onKey(await window.connectedApps.rotate(app.id));
    } catch (failure) {
      setError(errorText(failure));
    }
    onChanged();
  };

  const names = app.tools.map((id) => toolName(id) ?? id);
  return (
    <div className="flex flex-col gap-2">
      <Row label={app.name} note={reachLine(app)}>
        <button
          type="button"
          onClick={() => setAsking('rotate')}
          className={softButton}
        >
          New Key…
        </button>
        <button
          type="button"
          onClick={() => setAsking('revoke')}
          className={softButton}
        >
          Revoke…
        </button>
      </Row>
      {names.length > 0 && (
        <p className="text-xs text-ink-faint">
          {listWords(names)}
          {app.downloads ? '. May download from links.' : ''}
        </p>
      )}
      {asking === 'revoke' && (
        <Confirm
          action="Revoke"
          onConfirm={() => void act('revoke')}
          onCancel={() => setAsking(null)}
        >
          {app.name} loses access at once, and its key never works again. What
          it already made stays where it is.
        </Confirm>
      )}
      {asking === 'rotate' && (
        <Confirm
          action="Make New Key"
          onConfirm={() => void act('rotate')}
          onCancel={() => setAsking(null)}
        >
          The key ending in “{app.keyHint}” stops working at once. You’ll need
          to put the new one in {app.name}’s setup.
        </Confirm>
      )}
      {error && (
        <p role="alert" className="text-xs text-brand-text">
          {error}
        </p>
      )}
    </div>
  );
}

/** One thing an AI app did. */
function ActivityRow({
  entry,
  appName,
}: {
  entry: ActivityEntry;
  appName: string;
}) {
  const files = filesWords(entry);
  const outcome = outcomeWords[entry.outcome];
  return (
    <Row
      label={`${appName}: ${activityWords(entry, toolName)}`}
      note={files || undefined}
    >
      {outcome && <span className="text-xs text-brand-text">{outcome}</span>}
      <span className="shrink-0 text-xs text-ink-soft">
        {whenWords(entry.at)}
      </span>
    </Row>
  );
}

export function ConnectedApps() {
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  // The key just made, while its sheet shows; never kept past it.
  const [shown, setShown] = useState<{ made: AppKey; fresh: boolean } | null>(
    null,
  );

  const load = useCallback(() => {
    window.connectedApps
      .list()
      .then((all) => {
        setApps(all);
        setError('');
      })
      .catch((failure: unknown) => setError(errorText(failure)));
    window.connectedApps
      .activity()
      .then(setActivity)
      .catch(() => setActivity([]));
  }, []);

  useEffect(load, [load]);

  if (!apps) {
    return error ? (
      <p role="alert" className="text-[13px] text-brand-text">
        {error}
      </p>
    ) : null;
  }

  const listed = shownApps(apps);
  const nameOf = new Map(apps.map((app) => [app.id, app.name]));

  return (
    <>
      <Section
        title={CONNECTED_APPS.name}
        anchor={CONNECTED_APPS.id}
        detail="AI apps that can use Offlane’s tools"
        intro="An AI app you connect can run the tools you chose, on files in the folders you chose, even while Offlane’s window is closed. It never sees your History, your settings or the launcher."
        footer={
          <div className="flex items-center gap-2">
            <p role="status" className="flex-1 text-xs text-brand-text">
              {error}
            </p>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={goButton}
            >
              Add an AI App…
            </button>
          </div>
        }
      >
        {listed.length === 0 ? (
          <Row label="No AI Apps Yet" note="Add one to let it use Offlane." />
        ) : (
          listed.map((app) => (
            <AppRow
              key={app.id}
              app={app}
              onKey={(made) => setShown({ made, fresh: false })}
              onChanged={load}
            />
          ))
        )}
      </Section>

      <Section
        title={RECENT_ACTIVITY.name}
        anchor={RECENT_ACTIVITY.id}
        detail="What AI apps did lately"
      >
        {activity.length === 0 ? (
          <Row label="Nothing Yet" />
        ) : (
          activity.map((entry, index) => (
            <ActivityRow
              key={`${entry.at}-${index}`}
              entry={entry}
              appName={nameOf.get(entry.app) ?? 'A removed app'}
            />
          ))
        )}
      </Section>

      {adding && (
        <AddAppSheet
          onAdded={(made) => {
            setAdding(false);
            setShown({ made, fresh: true });
            load();
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {shown && (
        <KeySheet
          made={shown.made}
          fresh={shown.fresh}
          onClose={() => setShown(null)}
        />
      )}
    </>
  );
}
