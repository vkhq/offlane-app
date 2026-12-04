import { useEffect, useRef, useState } from 'react';

import type { AppKey } from '../../../shared/connectedApps';
import { Sheet } from '../../engines/Sheet';
import { goButton, smallButton } from '../../toolkit/styles';
import { codeSetup, desktopSetup, installedProgram } from './setup';

// The key an AI app was just given, with the exact setup for the two ways
// AI apps are set up, each to copy. It is shown once: the key lives only in
// this sheet's caller's state, which lets go of it as the sheet closes, and
// the core keeps only its hash.

/** A block of text to copy as it is, with its own Copy button. Main copies
 *  it, marked so clipboard histories don't keep the key in it. */
function CopyBlock({
  label,
  note,
  text,
}: {
  label: string;
  /** Where it goes, under its name. */
  note?: string;
  text: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = () => {
    window.connectedApps
      .copy(text)
      .then(() => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => setCopied(false));
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[12px] text-ink-soft">
          <span className="font-semibold">{label}</span>
          {note && <span className="text-ink-faint"> · {note}</span>}
        </p>
        <button
          type="button"
          onClick={copy}
          aria-label={`Copy ${label}`}
          className={smallButton}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-group px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-all text-ink select-text">
        {text}
      </pre>
    </div>
  );
}

export function KeySheet({
  made,
  fresh,
  onClose,
}: {
  made: AppKey;
  /** Whether the app was just added, rather than given a new key. */
  fresh: boolean;
  onClose: () => void;
}) {
  const { app, key } = made;
  const program = made.program ?? installedProgram;

  return (
    <Sheet
      titleId="connected-app-key"
      title={fresh ? `Connect ${app.name}` : `New Key for ${app.name}`}
      held
      onClose={onClose}
      footer={
        <>
          <p className="flex-1 text-xs text-ink-soft">
            Shown once. Offlane doesn’t keep the key.
          </p>
          <button type="button" onClick={onClose} className={goButton}>
            Done
          </button>
        </>
      }
    >
      <p className="text-[13px] text-ink-soft">
        {fresh
          ? `Add Offlane to ${app.name} with one of these. Copy it now: once this closes, the key can’t be shown again.`
          : `The old key has stopped working. Put this one in ${app.name}’s setup in its place. Copy it now: once this closes, it can’t be shown again.`}
      </p>
      {!made.program && (
        <p className="text-xs text-ink-soft">
          This build doesn’t include the program AI apps start, so these name
          where the installed app keeps it.
        </p>
      )}
      <CopyBlock label="Key" text={key} />
      <CopyBlock
        label="Claude Desktop"
        note="In its configuration file, under Settings › Developer"
        text={desktopSetup(program, key)}
      />
      <CopyBlock
        label="Claude Code"
        note="In Terminal"
        text={codeSetup(program, key)}
      />
    </Sheet>
  );
}
