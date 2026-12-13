import { useEffect, useState } from 'react';

import { engineWords, type MeetingNotesState } from '../../shared/meetingNotes';
import { forgetNotes } from '../meetings/MeetingNotes';
import { Row, Section, Switch } from './settingsParts';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Settings › Engines › Make Notes: notes from a meeting's recording,
 * written by a model on this Mac, off until turned on. Under the switch,
 * the engine that would write them, or what is missing, in the core's
 * words. Opening it asks macOS for nothing: the core only looks at which
 * engines are here. Turned off, the core stops notes being made and
 * forgets every set it made. Shown only where `window.meetingNotes` exists.
 */
export function MeetingNotesSettings() {
  const api = window.meetingNotes;
  const [state, setState] = useState<MeetingNotesState | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!api) return;
    let gone = false;
    api.state().then(
      (fresh) => {
        if (!gone) setState(fresh);
      },
      (failure: unknown) => {
        if (!gone) setError(errorText(failure));
      },
    );
    return () => {
      gone = true;
    };
  }, [api]);

  if (!api || (!state && !error)) return null;

  const save = (on: boolean) => {
    setError('');
    if (!on) forgetNotes();
    api
      .set(on)
      .then(setState, (failure: unknown) => setError(errorText(failure)));
  };

  return (
    <Section title="Make Notes" detail="Notes from a meeting’s recording">
      {state && (
        <Row
          label="Make Notes from Recordings"
          note={`A summary, what was decided and what is to be done, each with the moment it was said. ${engineWords(state)}`}
        >
          <Switch
            label="Make notes from recordings"
            checked={state.on}
            onChange={save}
          />
        </Row>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </Section>
  );
}
