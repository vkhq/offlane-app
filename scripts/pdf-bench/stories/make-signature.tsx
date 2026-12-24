// The New Signature sheet over a grey work area, with a stand-in for
// window.signatures that keeps what is added in memory and shows it behind
// the sheet. `?way=type` or `?way=picture` opens another way first;
// `?keeps=no` shows the sheet as it is when this Mac can't keep them.

import { useState } from 'react';

import type {
  NewSignature,
  SignatureInfo,
  SignaturesApi,
} from 'offlane-core/shared/pdf/signatures';
import {
  MakeSignature,
  type Way,
} from '../../../src/renderer/pdf/sign/MakeSignature';

const query = new URLSearchParams(location.search);
const start: Way =
  (['draw', 'type', 'picture'] as const).find(
    (way) => way === query.get('way'),
  ) ?? 'draw';
const keeps = query.get('keeps') !== 'no';

interface Made {
  info: SignatureInfo;
  url: string;
}

export default function MakeSignatureStory() {
  const [made, setMade] = useState<Made[]>([]);
  const [open, setOpen] = useState(true);

  const api: Pick<SignaturesApi, 'add'> = {
    add: async (signature: NewSignature) => {
      // As long as main takes, about, so Adding… shows.
      await new Promise((done) => setTimeout(done, 300));
      // Its bytes, or the same as base64 text: a signature may be either.
      const { png } = signature;
      const bytes =
        typeof png === 'string'
          ? Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
          : new Uint8Array(png);
      const blob = new Blob([bytes], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const info: SignatureInfo = {
        id: crypto.randomUUID().replaceAll('-', ''),
        label: signature.label || 'Signature',
        kind: signature.kind,
        made: Date.now(),
        width: bitmap.width,
        height: bitmap.height,
        kept: signature.keep,
      };
      bitmap.close();
      // The app's rules allow pictures from data: URLs, not blob: ones.
      const url = await new Promise<string>((done, fail) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result));
        reader.onerror = () => fail(reader.error);
        reader.readAsDataURL(blob);
      });
      setMade((all) => [...all, { info, url }]);
      return info;
    },
  };

  return (
    <main className="flex h-full flex-col bg-group">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-canvas px-4">
        <span className="font-medium">Contract.pdf</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ml-auto h-7 cursor-pointer rounded-lg bg-group px-3 text-[12px] font-medium hover:bg-field"
        >
          New Signature
        </button>
      </header>
      <ul className="flex flex-wrap items-start gap-4 p-8" data-made>
        {made.map(({ info, url }) => (
          <li
            key={info.id}
            className="flex flex-col items-center gap-1 rounded-xl bg-canvas p-3 shadow-float"
          >
            <img src={url} alt={info.label} className="h-16 max-w-60" />
            <span className="text-[12px] text-ink-soft">
              {info.label} · {info.kind} · {info.width} × {info.height}
              {info.kept ? '' : ' · until quit'}
            </span>
          </li>
        ))}
      </ul>
      {open && (
        <MakeSignature
          api={api}
          keeps={keeps}
          note={
            keeps
              ? null
              : 'This Mac can’t keep signatures safely, so they last until Offlane quits.'
          }
          start={start}
          onMade={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      )}
    </main>
  );
}
