// Add Password's screen: Lease.pdf on the Desk, and the card where a new
// password is typed twice, with the name to save as and the main button in
// the panel. The add-password-typed story shows it filled in, with its
// limits open, through `AddPasswordStory`.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { MainButton, SaveAs } from '../../../src/renderer/pdf/desk/Panel';
import {
  NewPasswordCard,
  useSecretTexts,
} from '../../../src/renderer/pdf/desk/PasswordCard';
import { useDocuments } from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import { readyDocs } from 'offlane-core/shared/pdf/desk';
import type { Limits } from 'offlane-core/shared/pdf/jobs';
import {
  LOCKED_SUFFIX,
  NO_LIMITS,
  lockReason,
} from 'offlane-core/shared/pdf/lock';

const tool = {
  id: 'add-password',
  name: 'Add Password',
  description: 'Protect a PDF so it needs a password to open.',
};

export function AddPasswordStory({
  typed = ['', ''],
  more = false,
  limits = NO_LIMITS,
}: {
  /** The password and its repeat, as if typed. */
  typed?: readonly [string, string];
  more?: boolean;
  limits?: Limits;
}) {
  useState(() => {
    seedTab('', `/${tool.id}`, {
      items: [
        {
          kind: 'saved-file',
          token: 'text-12',
          name: 'Lease.pdf',
          size: 0,
          type: 'application/pdf',
        },
      ],
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host typed={typed} more={more} limits={limits} />
    </MemoryRouter>
  );
}

function Host({
  typed,
  more: moreAtFirst,
  limits: limitsAtFirst,
}: {
  typed: readonly [string, string];
  more: boolean;
  limits: Limits;
}) {
  const documents = useDocuments({ single: true });
  const secrets = useSecretTexts(2);
  const [password, repeat] = secrets.texts;
  useState(() => {
    secrets.set(0, typed[0]);
    secrets.set(1, typed[1]);
    return null;
  });
  const [limits, setLimits] = useState(limitsAtFirst);
  const [more, setMore] = useState(moreAtFirst);
  const [name, setName] = useState('');
  const doc = readyDocs(documents.docs)[0];
  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        work={
          doc && (
            <NewPasswordCard
              name={doc.name}
              password={password}
              repeat={repeat}
              onPassword={(text) => secrets.set(0, text)}
              onRepeat={(text) => secrets.set(1, text)}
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
            placeholder={`Lease${LOCKED_SUFFIX}`}
          />
        }
        main={
          <MainButton
            label="Add Password"
            reason={lockReason(password, repeat)}
            onPress={() => {}}
          />
        }
      />
    </div>
  );
}

export default function AddPassword() {
  return <AddPasswordStory />;
}
