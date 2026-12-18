// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';

import { Row, Section, Switch } from '../../components/settingsParts';
import { sharing, useSharing } from './useSharing';
import {
  emptyWords,
  NOT_AVAILABLE,
  sentLine,
  sentTime,
  SHARING_NOTE,
  waitingWords,
} from './words';
import { RECENT_EVENTS, USAGE_DATA } from '../searchGroups';

// Settings › Privacy: whether anonymous usage data is shared, in one
// switch, and the events last sent, exactly as they went, so the person can
// see for themselves what leaves this Mac.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function Privacy() {
  const { state, recent } = useSharing();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // The events are held only while this pane shows.
  useEffect(() => sharing.watchRecent(), []);

  if (!state) return null;

  const set = async (on: boolean) => {
    setError('');
    setBusy(true);
    try {
      await sharing.set(on);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  // Newest first.
  const events = [...recent].reverse();

  return (
    <>
      <Section title={USAGE_DATA.name} anchor={USAGE_DATA.id}>
        <Row
          label="Share Anonymous Usage Data"
          note={
            error ? (
              <span role="alert" className="text-brand-text">
                {error}
              </span>
            ) : state.available ? (
              SHARING_NOTE
            ) : (
              NOT_AVAILABLE
            )
          }
        >
          <Switch
            label="Share anonymous usage data"
            checked={state.on}
            // Where nothing can be sent it can't be turned on, but one
            // left on can always be turned off.
            disabled={busy || (!state.available && !state.on)}
            onChange={(on) => void set(on)}
          />
        </Row>
      </Section>

      <Section
        title={RECENT_EVENTS.name}
        anchor={RECENT_EVENTS.id}
        detail={waitingWords(state)}
      >
        {events.length === 0 ? (
          <p className="text-xs text-ink-soft">{emptyWords(state)}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {events.map((sent, index) => {
              const { name, details } = sentLine(sent);
              return (
                <li
                  key={`${sent.at}:${index}`}
                  className="flex items-baseline gap-3"
                >
                  <span className="shrink-0 font-mono text-[11px] text-ink select-text">
                    {name}
                  </span>
                  <span
                    title={details}
                    className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-soft select-text"
                  >
                    {details}
                  </span>
                  <time
                    dateTime={new Date(sent.at).toISOString()}
                    className="shrink-0 text-xs text-ink-faint tabular-nums"
                  >
                    {sentTime(sent.at)}
                  </time>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}
