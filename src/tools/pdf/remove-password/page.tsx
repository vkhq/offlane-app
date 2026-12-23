import { useEffect, useRef, useState } from 'react';

import { type DeskDoc, SIGNED, mainReason } from 'offlane-core/shared/pdf/desk';
import {
  type PressDoc,
  UNLOCKED_SUFFIX,
  type UnlockDoc,
  afterUnlock,
  notOpened,
  unlockView,
} from 'offlane-core/shared/pdf/unlock';
import {
  Desk,
  MainButton,
  SaveAs,
  Strip,
  type ToolPageProps,
  useDeskRun,
  useDocuments,
  useSecretTexts,
  useTabState,
} from '../../ui';
import { UnlockCard } from './UnlockCard';

/** A PDF's name without ".pdf", for the name it is saved as. */
const stemOf = (name: string) => name.replace(/\.pdf$/i, '');

/** A file as the card's decisions see it. */
function unlockDocOf(doc: DeskDoc): UnlockDoc {
  if (doc.state !== 'ready') {
    return { key: doc.key, name: doc.name, state: doc.state };
  }
  return {
    key: doc.key,
    name: doc.name,
    state: 'ready',
    encrypted: doc.info.encrypted,
    limited: doc.info.limits,
  };
}

/** A file as a press's next step sees it. */
function pressDocOf(doc: DeskDoc): PressDoc {
  if (doc.state === 'locked') {
    return { key: doc.key, state: 'locked', trying: doc.trying };
  }
  if (doc.state === 'ready') {
    return { key: doc.key, state: 'ready', signed: doc.info.signed };
  }
  return { key: doc.key, state: doc.state };
}

/** A press waiting for the files it unlocked to settle before it runs. */
interface Pending {
  keys: string[];
  /** A ticket for the password typed, as an owner password, or ''. */
  owner: string;
  mine: boolean;
}

/**
 * Remove Password's screen: the PDFs on the Desk, and a card in the middle
 * with one field. The password typed there is tried once on each locked
 * file, in main, as the Desk's own Unlock tries one; those it opens are
 * saved as copies that need no password, and those it doesn't are named.
 * A PDF that only limits what can be done loses its limits with the owner
 * password, or once the person ticks that it is theirs to change.
 */
export default function RemovePasswordPage({ tool }: ToolPageProps) {
  const documents = useDocuments();
  const [name, setName] = useTabState('name', '');
  const desk = useDeskRun({
    tool,
    documents,
    choices: [name],
    action: 'Remove Password',
  });
  const typed = useSecretTexts(1);
  const [password] = typed.texts;
  const [mine, setMine] = useState(false);
  const [said, setSaid] = useState({ words: '', wrong: false });
  const [pending, setPending] = useState<Pending | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const docs = documents.docs.map(unlockDocOf);
  const view = unlockView(docs, password, mine);

  // Other files start afresh: what was typed, and the yes, were for the
  // ones before.
  const keys = documents.docs.map((doc) => doc.key).join();
  useEffect(() => {
    typed.clear();
    setMine(false);
    setSaid({ words: '', wrong: false });
    // Cleared only when the files change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  // Once a run has saved all it was to, its password is let go of, unless
  // something else was typed since the button was pressed.
  const typedSince = useRef(false);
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

  const onPassword = (text: string) => {
    typedSince.current = true;
    typed.set(0, text);
    if (said.words) setSaid({ words: '', wrong: false });
  };

  // A press is one at a time, from the button or ↵, until it has run.
  const pressing = useRef(false);
  const save = async () => {
    if (pressing.current || pending || desk.working) return;
    const why = mainReason({
      docs: documents.docs,
      toolReason: view.reason,
      takesLocked: true,
    });
    if (why) return;
    pressing.current = true;
    // What this press is for, as it was when pressed.
    const typedNow = password;
    const plan = view;
    setSaid({ words: '', wrong: false });
    try {
      if (!(await documents.check())) return;
      const wrong: string[] = [];
      for (const key of plan.unlock) {
        // The one password typed, tried once on each locked file. Main
        // keeps it for the file it opens, and the run names it by ticket.
        const result = await documents.unlock(key, typedNow);
        if (result.state === 'wrong') wrong.push(key);
        else if (result.state === 'refused' && result.words) {
          setSaid({ words: result.words, wrong: false });
          return;
        }
      }
      if (wrong.length > 0) {
        const names = wrong.map(
          (key) => docs.find((doc) => doc.key === key)?.name ?? '',
        );
        setSaid({ words: notOpened(names), wrong: true });
        field.current?.focus();
        field.current?.select();
      }
      const runKeys = plan.run.filter((key) => !wrong.includes(key));
      if (runKeys.length === 0) return;
      // Main holds the password; the run carries only a ticket for it.
      const owner = plan.owner
        ? await window.pdf.setSecret(null, typedNow)
        : '';
      typedSince.current = false;
      setPending({ keys: runKeys, owner, mine });
    } catch (error) {
      // Main turned the password away (too quick, or a file closed): what
      // it said is shown, never the password.
      setSaid({
        words:
          error instanceof Error && error.message
            ? error.message
            : 'That password couldn’t be tried. Try again.',
        wrong: false,
      });
    } finally {
      pressing.current = false;
    }
  };

  // The files a press unlocked are open once the Desk has drawn them so;
  // then the run starts, with the Desk as it is now.
  useEffect(() => {
    if (!pending) return;
    const next = afterUnlock(
      pending.keys,
      documents.docs.map(pressDocOf),
      documents.warned,
    );
    if (next.do === 'wait') return;
    setPending(null);
    if (next.do === 'stop') {
      setSaid({ words: next.words, wrong: false });
      return;
    }
    if (next.do === 'warn') {
      // Said once: the next press saves anyway.
      for (const key of next.keys) documents.warn(key);
      setSaid({
        words: `${SIGNED} Press ${view.button} again to save anyway.`,
        wrong: false,
      });
      return;
    }
    desk
      .run({
        keys: next.keys,
        values: { owner: pending.owner, mine: pending.mine, name },
        password: 'open',
      })
      .catch((error: unknown) =>
        console.warn('The run could not be started:', error),
      );
    // Runs when a press is waiting and the files change under it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, documents.docs]);

  const press = () =>
    save().catch((error: unknown) =>
      console.warn('The password could not be tried:', error),
    );

  const single =
    view.run.length === 1 ? docs.find((doc) => doc.key === view.run[0]) : null;
  const stem = single ? stemOf(single.name) : '';

  return (
    <Desk
      tool={tool}
      documents={documents}
      several
      takesLocked
      holding={desk.working || pending !== null}
      work={
        <UnlockCard
          view={view}
          docs={docs}
          password={password}
          onPassword={onPassword}
          mine={mine}
          onMine={setMine}
          said={said.words}
          wrong={said.wrong}
          fieldRef={field}
          onSubmit={() => void press()}
        />
      }
      panel={
        view.run.length <= 1 ? (
          <SaveAs
            value={name}
            onChange={setName}
            placeholder={`${stem || 'PDF'}${UNLOCKED_SUFFIX}`}
          />
        ) : undefined
      }
      main={
        <MainButton label={view.button} reason={view.reason} onPress={press} />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}
