// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { brand } from 'offlane-core/shared/brand';
import { FEEDBACK_LONGEST } from 'offlane-core/shared/diagnostics/feedback';
import { DIAGNOSTICS_DAYS } from 'offlane-core/shared/diagnostics/report';
import {
  diagnosticsDoneWords,
  feedbackDoneWords,
  feedbackProblem,
  roomWords,
} from '../../../shared/support';
import {
  Row,
  Section,
  softButton,
  Switch,
} from '../../components/settingsParts';
import { goButton } from '../../toolkit/styles';
import {
  showFolderCardAgain,
  useFolderCardAnswered,
} from '../folder/FolderSteps';
import { DIAGNOSTICS, FOLDER_CARD, SEND_FEEDBACK } from '../searchGroups';

// Settings › Support: Send Diagnostics, which makes a file of Offlane's
// logs with anything that names the person or their files taken out, and
// Send Feedback, a form that becomes an email in the person's own email
// app. Offlane sends nothing itself: the file is shown in Finder and the
// email waits to be sent. And a way to bring back Home's card about the
// Offlane folder, for whoever chose Not Now on it.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** What was last done or went wrong, said under a section. */
type Said = { error: boolean; words: string };

// No width here: each field gives its own where it is used, as two width
// classes on one element leave which one wins to the stylesheet's order.
const field =
  'rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50';

/** A line under a section: an error at once, anything else when it comes. */
function Status({ said }: { said: Said | null }) {
  return (
    <p
      role={said?.error ? 'alert' : 'status'}
      className={`flex-1 text-xs ${said?.error ? 'text-brand-text' : 'text-ink-soft'}`}
    >
      {said?.words}
    </p>
  );
}

function Diagnostics() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);

  const send = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const name = await window.support.sendDiagnostics();
      setSaid({ error: false, words: diagnosticsDoneWords(name) });
    } catch (failure) {
      setSaid({ error: true, words: errorText(failure) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title={DIAGNOSTICS.name}
      anchor={DIAGNOSTICS.id}
      detail="A file to send when something goes wrong"
      footer={said && <Status said={said} />}
    >
      <Row
        label="Diagnostics File"
        note={`Makes a zip of Offlane’s logs from the last ${DIAGNOSTICS_DAYS} days, its versions, your macOS, your Mac’s chip and each permission’s state, and shows it in Finder. File names, paths and copied text are left out. Nothing is sent.`}
      >
        <button
          type="button"
          disabled={busy}
          onClick={() => void send().catch(() => {})}
          className={softButton}
        >
          {busy ? 'Making…' : 'Send Diagnostics'}
        </button>
      </Row>
    </Section>
  );
}

function FeedbackForm() {
  const [text, setText] = useState('');
  const [email, setEmail] = useState('');
  const [diagnostics, setDiagnostics] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);

  const room = roomWords(text);
  const tooLong = text.length > FEEDBACK_LONGEST;

  const send = async () => {
    const problem = feedbackProblem(text, email);
    if (problem) {
      setSaid({ error: true, words: problem });
      return;
    }
    setBusy(true);
    setSaid(null);
    try {
      const name = await window.support.sendFeedback({
        text,
        email: email.trim() === '' ? null : email,
        diagnostics,
      });
      // The words stay in the form: the email may yet be closed unsent.
      setSaid({ error: false, words: feedbackDoneWords(name) });
    } catch (failure) {
      setSaid({ error: true, words: errorText(failure) });
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (!busy) void send().catch(() => {});
  };

  return (
    <form onSubmit={submit}>
      <Section
        title={SEND_FEEDBACK.name}
        anchor={SEND_FEEDBACK.id}
        detail="What works, what doesn’t, what’s missing"
        footer={
          <div className="flex items-center gap-2">
            <Status said={said} />
            <button
              type="submit"
              disabled={busy || text.trim() === ''}
              className={goButton}
            >
              {busy ? 'Opening…' : 'Send Feedback'}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-1">
          <textarea
            aria-label="Feedback"
            aria-invalid={tooLong}
            aria-describedby="feedback-room"
            value={text}
            rows={6}
            placeholder="Write a few words"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // ⌘↵ sends, as ↵ alone is a new line here.
              if (event.key === 'Enter' && event.metaKey) submit(event);
            }}
            className={`${field} w-full resize-none py-2`}
          />
          <p
            id="feedback-room"
            className={`text-right text-xs tabular-nums ${tooLong ? 'text-brand-text' : 'text-ink-faint'}`}
          >
            {room}
          </p>
        </div>
        <Row label="Your Email" note="Optional. Only so we can write back.">
          <input
            type="email"
            aria-label="Your email, optional"
            value={email}
            placeholder="name@example.com"
            autoComplete="email"
            spellCheck={false}
            onChange={(event) => setEmail(event.target.value)}
            className={`${field} h-7 w-52 shrink-0 text-right`}
          />
        </Row>
        <Row
          label="Include Diagnostics"
          note="Makes the diagnostics file and shows it in Finder, for you to attach."
        >
          <Switch
            label="Include diagnostics"
            checked={diagnostics}
            onChange={setDiagnostics}
          />
        </Row>
        <p className="text-xs text-ink-faint">
          Opens an email to {brand.supportEmail} in your email app, already
          written. Nothing leaves this Mac until you send it. ⌘↵ sends from the
          text.
        </p>
      </Section>
    </form>
  );
}

/** Home's Offlane folder card, answered with Not Now for good: this drops
 *  the answer, so Home asks again while no folder is chosen. */
function FolderCardAgain() {
  const answered = useFolderCardAnswered();
  const [said, setSaid] = useState<Said | null>(null);

  const showAgain = () => {
    showFolderCardAgain();
    setSaid({
      error: false,
      words: 'Home shows the card again while no folder is chosen.',
    });
  };

  return (
    <Section
      title={FOLDER_CARD.name}
      anchor={FOLDER_CARD.id}
      detail="Home’s question about the Offlane folder"
      footer={said && <Status said={said} />}
    >
      <Row
        label="Folder Card on Home"
        note="Home asks once whether to save your settings and everything you make to one folder. If you chose Not Now, this brings the card back."
      >
        <button
          type="button"
          disabled={!answered}
          onClick={showAgain}
          className={softButton}
        >
          Show the Offlane Folder Card Again
        </button>
      </Row>
    </Section>
  );
}

export function Support() {
  // Each a section of its own, spaced as the Settings window spaces them.
  return (
    <>
      <Diagnostics />
      <FeedbackForm />
      <FolderCardAgain />
    </>
  );
}
