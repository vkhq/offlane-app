import { useEffect, useRef } from 'react';

import { readyDocs } from 'offlane-core/shared/pdf/desk';
import type { Limits } from 'offlane-core/shared/pdf/jobs';
import {
  LOCKED_SUFFIX,
  NO_LIMITS,
  lockReason,
} from 'offlane-core/shared/pdf/lock';
import {
  Desk,
  MainButton,
  NewPasswordCard,
  SaveAs,
  Strip,
  type ToolPageProps,
  useDeskRun,
  useDocuments,
  useSecretTexts,
  useTabState,
} from '../../ui';

/** A PDF's name without ".pdf", for the name it is saved as. */
const stemOf = (name: string) => name.replace(/\.pdf$/i, '');

/**
 * Add Password's screen: one PDF, and a card in the middle where the new
 * password is typed twice. The main button saves a copy that asks for it,
 * which the job opens again and checks before it is kept. The password is
 * sent to main for a ticket only as the button is pressed, and the fields
 * are cleared once the copy is saved.
 */
export default function AddPasswordPage({ tool }: ToolPageProps) {
  const documents = useDocuments({ single: true });
  const [limits, setLimits] = useTabState<Limits>('limits', NO_LIMITS);
  const [name, setName] = useTabState('name', '');
  const desk = useDeskRun({
    tool,
    documents,
    choices: [limits, name],
    action: 'Add Password',
  });
  const typed = useSecretTexts(2);
  const [password, repeat] = typed.texts;
  const [more, setMore] = useTabState('more', false);

  const doc = readyDocs(documents.docs)[0];
  const stem = doc ? stemOf(doc.name) : '';

  // Another file in this one's place starts afresh: what was typed was for
  // the one before.
  const key = documents.docs[0]?.key;
  useEffect(() => {
    typed.clear();
    // Cleared only when the file changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Once a run has saved all it was to, its password is let go of, unless
  // something else was typed since the button was pressed.
  const typedSince = useRef(false);
  const type = (at: number) => (text: string) => {
    typedSince.current = true;
    typed.set(at, text);
  };
  const cleared = useRef('');
  const finished =
    desk.jobs.length > 0 && desk.jobs.every((job) => job.status === 'done')
      ? desk.jobs.map((job) => job.id).join()
      : '';
  useEffect(() => {
    if (!finished || cleared.current === finished) return;
    cleared.current = finished;
    if (!typedSince.current) typed.clear();
    // Cleared once for each run that finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const save = async () => {
    if (lockReason(password, repeat)) return;
    // Main holds the password; the run carries only a ticket for it.
    const ticket = await window.pdf.setSecret(null, password);
    typedSince.current = false;
    await desk.run({
      values: {
        password: ticket,
        // As booleans whatever History gave back: each is allowed unless
        // it was turned off.
        print: limits.print !== false,
        copy: limits.copy !== false,
        edit: limits.edit !== false,
        name,
      },
      password: 'open',
    });
  };

  return (
    <Desk
      tool={tool}
      documents={documents}
      holding={desk.working}
      work={
        doc && (
          <NewPasswordCard
            name={doc.name}
            password={password}
            repeat={repeat}
            onPassword={type(0)}
            onRepeat={type(1)}
            limits={limits}
            onLimits={setLimits}
            had={doc.info.limits}
            more={more}
            onMore={setMore}
          />
        )
      }
      panel={
        <SaveAs
          value={name}
          onChange={setName}
          placeholder={`${stem || 'PDF'}${LOCKED_SUFFIX}`}
        />
      }
      main={
        <MainButton
          label="Add Password"
          reason={lockReason(password, repeat)}
          onPress={save}
        />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}
