// Remove Password's screen: Locked.pdf on the Desk, and the card with its
// one field, the name to save as and the main button in the panel. The
// other remove-password-* stories show a PDF that only has limits, and
// several files at once, through `RemovePasswordStory`. The bench's
// password is "Bench Password".

import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { MainButton, SaveAs } from '../../../src/renderer/pdf/desk/Panel';
import { useSecretTexts } from '../../../src/renderer/pdf/desk/PasswordCard';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import type { DeskDoc } from 'offlane-core/shared/pdf/desk';
import {
  UNLOCKED_SUFFIX,
  type UnlockDoc,
  unlockView,
} from 'offlane-core/shared/pdf/unlock';
import { UnlockCard } from '../../../src/tools/pdf/remove-password/UnlockCard';

const tool = {
  id: 'remove-password',
  name: 'Remove Password',
  description: 'Unlock a PDF you know the password for.',
};

/** The bench's samples by token, with the names the bench gives them. */
const names: Record<string, string> = {
  'text-3': 'Three Pages.pdf',
  locked: 'Locked.pdf',
  limited: 'Limited.pdf',
};

const sample = (token: string): DeskItem => ({
  kind: 'saved-file',
  token,
  name: names[token] ?? `${token}.pdf`,
  size: 0,
  type: 'application/pdf',
});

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

export function RemovePasswordStory({
  tokens = ['locked'],
  typed = '',
  mine = false,
  said = '',
}: {
  tokens?: readonly string[];
  /** The password, as if typed. */
  typed?: string;
  mine?: boolean;
  /** What the last press came to. */
  said?: string;
}) {
  useState(() => {
    seedTab('', `/${tool.id}`, { items: tokens.map(sample) });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host typed={typed} mine={mine} said={said} />
    </MemoryRouter>
  );
}

function Host({
  typed,
  mine: mineAtFirst,
  said,
}: {
  typed: string;
  mine: boolean;
  said: string;
}) {
  const documents = useDocuments();
  const secrets = useSecretTexts(1);
  useState(() => {
    secrets.set(0, typed);
    return null;
  });
  const [password] = secrets.texts;
  const [mine, setMine] = useState(mineAtFirst);
  const [name, setName] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const docs = documents.docs.map(unlockDocOf);
  const view = unlockView(docs, password, mine);
  const single =
    view.run.length === 1
      ? docs.find((doc) => doc.key === view.run[0])
      : undefined;
  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        several
        takesLocked
        work={
          <UnlockCard
            view={view}
            docs={docs}
            password={password}
            onPassword={(text) => secrets.set(0, text)}
            mine={mine}
            onMine={setMine}
            said={said}
            wrong={said !== ''}
            fieldRef={field}
            onSubmit={() => {}}
          />
        }
        panel={
          view.run.length <= 1 ? (
            <SaveAs
              value={name}
              onChange={setName}
              placeholder={`${single ? single.name.replace(/\.pdf$/i, '') : 'PDF'}${UNLOCKED_SUFFIX}`}
            />
          ) : undefined
        }
        main={
          <MainButton
            label={view.button}
            reason={view.reason}
            onPress={() => {}}
          />
        }
      />
    </div>
  );
}

export default function RemovePassword() {
  return <RemovePasswordStory />;
}
