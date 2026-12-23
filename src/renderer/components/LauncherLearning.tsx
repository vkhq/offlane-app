import { useState } from 'react';

import { LAUNCHER_LEARNING } from '../settings/launcher/group';
import { RESET_LEARNING_ASK } from './askWords';
import { Row, Section, softButton } from './settingsParts';
import { AskOver } from './StopRunsDialog';

/**
 * Settings › Launcher's Reset Learning: forgets what the launcher learnt
 * about which items are used, once it has asked, as that can't be undone.
 */
export function LauncherLearning({
  note,
  onReset,
}: {
  /** What it did, once it has. */
  note: string;
  /** Forgets it all. */
  onReset: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <Section title={LAUNCHER_LEARNING.name} anchor={LAUNCHER_LEARNING.id}>
      <Row
        label="Reset Learning"
        note={
          note ||
          'Forget which tools and commands you use most, what you type to find them, and Calculator History. Results go back to their plain order.'
        }
      >
        <button
          type="button"
          onClick={() => setAsking(true)}
          className={softButton}
        >
          Reset…
        </button>
      </Row>
      {asking && (
        <AskOver
          {...RESET_LEARNING_ASK}
          onConfirm={() => {
            setAsking(false);
            onReset();
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </Section>
  );
}
