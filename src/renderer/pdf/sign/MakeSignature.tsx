// SPDX-License-Identifier: GPL-3.0-or-later
// The New Signature sheet: draw it, type it or take it from a picture, in
// black or blue, and keep it on this Mac or only until Offlane quits. What
// is made in each way stays while the person switches between them, and
// only the way shown is kept. An empty signature can't be added.
//
// The sheet sends main a PNG it drew itself; main checks it and makes it
// again before keeping it, so nothing here is trusted there.

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import type {
  SignatureInfo,
  SignatureKind,
  SignaturesApi,
} from '../../../shared/pdf/signatures';
import { Draw, drawnPng } from './Draw';
import { FromPicture, type Picture, picturePng } from './FromPicture';
import { type HandFace, TypeIt, typedPng } from './TypeIt';
import {
  type InkColour,
  type InkState,
  MAX_TYPED,
  cleanTyped,
  emptyInk,
  hasInk,
  inkColours,
  labelFor,
  undoInk,
} from './ink';

/** The three ways to make one, in the order the sheet shows them. */
export type Way = 'draw' | 'type' | 'picture';

const ways: readonly { id: Way; name: string; kind: SignatureKind }[] = [
  { id: 'draw', name: 'Draw', kind: 'drawn' },
  { id: 'type', name: 'Type', kind: 'typed' },
  { id: 'picture', name: 'Picture', kind: 'picture' },
];

const swatch: Record<InkColour, { name: string; className: string }> = {
  black: { name: 'Black', className: 'bg-neutral-900' },
  blue: { name: 'Blue', className: 'bg-blue-800' },
};

/** Why a way has nothing to add yet, said when Add is pressed anyway. */
const nothingYet: Record<Way, (what: string) => string> = {
  draw: (what) => `Draw your ${what} first.`,
  type: (what) => `Type your ${what} first.`,
  picture: () =>
    'Nothing is left once the paper is taken out. Drag Keep Faint Lines to the right.',
};

export function MakeSignature({
  api = window.signatures,
  keeps,
  note,
  making = 'signature',
  start = 'draw',
  onMade,
  onCancel,
}: {
  /** Where the signature is kept: window.signatures, or a stand-in. */
  api?: Pick<SignaturesApi, 'add'>;
  /** Whether signatures can be kept on this Mac, and if not, why. */
  keeps: boolean;
  note: string | null;
  /** A signature, or initials: only the words differ. */
  making?: 'signature' | 'initials';
  /** The way shown first. */
  start?: Way;
  /** Called with what main kept. */
  onMade: (info: SignatureInfo) => void;
  onCancel: () => void;
}) {
  const what = making === 'initials' ? 'initials' : 'signature';
  const Title = making === 'initials' ? 'Initials' : 'Signature';

  const [way, setWay] = useState<Way>(start);
  const [colour, setColour] = useState<InkColour>('black');
  const [ink, setInk] = useState<InkState>(emptyInk);
  const [typed, setTyped] = useState('');
  const [face, setFace] = useState<HandFace>('caveat');
  const [picture, setPicture] = useState<Picture | null>(null);
  const [label, setLabel] = useState('');
  const [keep, setKeep] = useState(keeps);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  const sheet = useRef<HTMLFormElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  /** Set at once, unlike `saving`, so a second press before the next
   *  render adds nothing more. */
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // Keeping on this Mac can't be asked for when it isn't possible.
  useEffect(() => {
    if (!keeps) setKeep(false);
  }, [keeps]);

  // The chosen tab takes focus as the sheet opens, unless a way's own
  // field already has it.
  useEffect(() => {
    if (!sheet.current?.contains(document.activeElement))
      tabs.current
        ?.querySelector<HTMLElement>('[aria-selected="true"]')
        ?.focus();
  }, []);

  // Whatever was said about the last try goes once anything changes.
  useEffect(() => {
    setProblem('');
  }, [way, ink, typed, picture]);

  const ready =
    way === 'draw'
      ? hasInk(ink)
      : way === 'type'
        ? cleanTyped(typed).trim() !== ''
        : picture !== null;

  const add = async () => {
    if (busy.current || !ready) return;
    busy.current = true;
    setSaving(true);
    setProblem('');
    try {
      const png =
        way === 'draw'
          ? await drawnPng(ink.strokes, colour)
          : way === 'type'
            ? await typedPng(typed, face, colour)
            : picture && (await picturePng(picture, colour));
      if (!live.current) return;
      if (!png) {
        setProblem(nothingYet[way](what));
        return;
      }
      const kind = ways.find((one) => one.id === way)!.kind;
      const info = await api.add({
        label:
          labelFor(label, way === 'type' ? typed : null) ||
          (making === 'initials' ? 'Initials' : ''),
        kind,
        png,
        keep,
      });
      if (live.current) onMade(info);
    } catch (error) {
      // Main's words are meant for the person: what happened, and what to
      // do. Anything else is said plainly.
      if (live.current)
        setProblem(
          error instanceof Error && error.message
            ? error.message
            : `The ${what} couldn’t be added. Try again.`,
        );
    } finally {
      busy.current = false;
      if (live.current) setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    const target = event.target as HTMLElement;
    const typing =
      target instanceof HTMLInputElement &&
      (target.type === 'text' || target.type === 'search');
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!busy.current) onCancel();
      return;
    }
    if (
      event.key === 'z' &&
      event.metaKey &&
      !event.shiftKey &&
      !typing &&
      way === 'draw'
    ) {
      event.preventDefault();
      setInk(undoInk(ink));
      return;
    }
    if (event.key === 'Tab') {
      // Focus stays in the sheet while it is open.
      const focusable = [
        ...(sheet.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex="0"]',
        ) ?? []),
      ].filter((element) => element.offsetParent !== null);
      const [first, last] = [focusable[0], focusable.at(-1)];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const pickWay = (index: number) => {
    const next = ways[(index + ways.length) % ways.length];
    setWay(next.id);
    tabs.current
      ?.querySelector<HTMLElement>(`[data-way="${next.id}"]`)
      ?.focus();
  };

  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-6 py-4"
      // Files dropped on the sheet go nowhere but to its picture's place,
      // which takes them first: never to the page behind it.
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'none';
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <form
        ref={sheet}
        role="dialog"
        aria-modal
        aria-labelledby="make-signature-title"
        onKeyDown={onKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          add().catch(() => {});
        }}
        className="flex max-h-full w-full max-w-130 flex-col gap-3 overflow-y-auto rounded-2xl bg-canvas p-5 shadow-popup"
      >
        <h2 id="make-signature-title" className="text-[15px] font-semibold">
          New {Title}
        </h2>

        <div className="flex items-center justify-between gap-3">
          <div
            ref={tabs}
            role="tablist"
            aria-label={`How to make your ${what}`}
            className="flex rounded-lg bg-group p-0.5"
            onKeyDown={(event) => {
              const at = ways.findIndex((one) => one.id === way);
              if (event.key === 'ArrowRight') {
                event.preventDefault();
                pickWay(at + 1);
              } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                pickWay(at - 1);
              }
            }}
          >
            {ways.map((one) => {
              const chosen = one.id === way;
              return (
                <button
                  key={one.id}
                  type="button"
                  role="tab"
                  data-way={one.id}
                  id={`make-signature-${one.id}`}
                  aria-selected={chosen}
                  aria-controls="make-signature-way"
                  tabIndex={chosen ? 0 : -1}
                  onClick={() => setWay(one.id)}
                  className={`h-6.5 cursor-pointer rounded-md px-3 text-[12px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-brand/25 ${
                    chosen
                      ? 'bg-canvas text-ink shadow-float'
                      : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {one.name}
                </button>
              );
            })}
          </div>

          <div
            role="radiogroup"
            aria-label="Ink"
            className="flex items-center gap-2"
          >
            {inkColours.map((one) => {
              const chosen = one === colour;
              return (
                <button
                  key={one}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  aria-label={swatch[one].name}
                  title={swatch[one].name}
                  onClick={() => setColour(one)}
                  className={`size-5 cursor-pointer rounded-full outline-none ring-offset-2 ring-offset-canvas focus-visible:ring-3 focus-visible:ring-brand/40 ${swatch[one].className} ${
                    chosen ? 'ring-2 ring-ink-soft' : ''
                  }`}
                />
              );
            })}
          </div>
        </div>

        <div
          id="make-signature-way"
          role="tabpanel"
          aria-labelledby={`make-signature-${way}`}
        >
          {way === 'draw' && (
            <Draw ink={ink} colour={colour} onInk={setInk} label={what} />
          )}
          {way === 'type' && (
            <TypeIt
              text={typed}
              face={face}
              colour={colour}
              onText={setTyped}
              onFace={setFace}
              label={what}
            />
          )}
          {way === 'picture' && (
            <FromPicture
              picture={picture}
              colour={colour}
              onPicture={setPicture}
              label={what}
            />
          )}
        </div>

        <label className="flex items-center gap-3 text-[12px] text-ink-soft">
          <span className="w-10 shrink-0">Label</span>
          <input
            type="text"
            value={label}
            maxLength={MAX_TYPED * 2}
            spellCheck={false}
            autoComplete="off"
            placeholder={
              way === 'type' && cleanTyped(typed).trim()
                ? cleanTyped(typed).trim()
                : Title
            }
            onChange={(event) => setLabel(cleanTyped(event.target.value))}
            className="h-7 min-w-0 flex-1 rounded-lg bg-field px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-faint focus-visible:ring-3 focus-visible:ring-brand/25"
          />
        </label>

        <div className="flex flex-col gap-0.5">
          <label
            className={`flex items-center gap-2 text-[13px] ${keeps ? 'cursor-pointer' : 'text-ink-faint'}`}
          >
            <input
              type="checkbox"
              className="accent-brand"
              checked={keep}
              disabled={!keeps}
              onChange={(event) => setKeep(event.target.checked)}
            />
            Keep on this Mac
          </label>
          <p className="pl-5.5 text-[12px] leading-snug text-ink-soft">
            {keeps
              ? keep
                ? 'Kept encrypted, for the next time you sign.'
                : 'Kept only until Offlane quits.'
              : (note ?? 'Kept only until Offlane quits.')}
          </p>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <p
            role="alert"
            className="min-w-0 flex-1 text-[12px] leading-snug text-red-600"
          >
            {problem}
          </p>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="h-8 shrink-0 cursor-pointer rounded-lg bg-group px-3.5 text-[13px] font-medium hover:bg-field disabled:cursor-default"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!ready || saving}
            className="h-8 shrink-0 cursor-pointer rounded-lg bg-brand px-3.5 text-[13px] font-medium text-white outline-none hover:opacity-90 focus-visible:ring-3 focus-visible:ring-brand/25 disabled:cursor-default disabled:opacity-40 disabled:hover:opacity-40"
          >
            {saving ? 'Adding…' : `Add ${Title}`}
          </button>
        </div>
      </form>
    </div>
  );
}
