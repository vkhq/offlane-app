// SPDX-License-Identifier: GPL-3.0-or-later
// Sign's panel: the signatures kept, as tiles to pick up and place, with
// New Signature and New Initials, which open the sheet they are made on;
// then a tick and a cross. Picking one up makes it follow the pointer over
// the pages until a click places it (see Things.tsx); Place on Page puts it
// in the middle of the page in view, for those not using a pointer.
//
// `useSignatures` keeps the list and each one's picture, which main gives
// only as a data: URL asked for by id.

import {
  type ComponentType,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import {
  MAX_SIGNATURES,
  type SignatureInfo,
  type SignatureList,
  type SignaturesApi,
} from 'offlane-core/shared/pdf/signatures';
import type { Carried } from 'offlane-core/shared/pdf/place';
import { Check, type IconProps, Plus, X } from '../../components/icons';
import { smallButton } from '../../toolkit/styles';
import { PanelSection } from '../desk/Panel';
import type { Placing } from '../viewer/Things';
import { MakeSignature } from './MakeSignature';

export interface Signatures {
  /** Every signature, newest last; empty until they have been read. */
  items: SignatureInfo[];
  /** Whether new ones can be kept on this Mac, and if not, why. */
  keeps: boolean;
  note: string | null;
  /** Each one's picture by id, as a data: URL, once it has come. */
  pictures: ReadonlyMap<string, string>;
  /** The list has been read, or failed to be. */
  read: boolean;
  /** What went wrong last, in words for the person, or ''. */
  problem: string;
  /** A new one main kept: added to the list, its picture asked for. */
  added: (info: SignatureInfo) => void;
  /** Deletes one; whether it was. */
  remove: (id: string) => Promise<boolean>;
}

/** The signatures kept, and their pictures. */
export function useSignatures(
  api: Pick<SignaturesApi, 'list' | 'picture' | 'remove'> = window.signatures,
): Signatures {
  const [list, setList] = useState<SignatureList | null>(null);
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [problem, setProblem] = useState('');
  const asked = useRef(new Set<string>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const ask = useCallback(
    (ids: readonly string[]) => {
      for (const id of ids) {
        if (asked.current.has(id)) continue;
        asked.current.add(id);
        api
          .picture(id)
          .then((url) => {
            // Only a picture main made is shown.
            if (!live.current || !url.startsWith('data:image/png;base64,'))
              return;
            setPictures((now) => new Map(now).set(id, url));
          })
          .catch(() => {
            // Shown as an empty tile, and asked for again next time.
            asked.current.delete(id);
          });
      }
    },
    [api],
  );

  // A list just read: pictures asked for those new to it, and let go of
  // for those no longer in it.
  const take = useCallback(
    (next: SignatureList) => {
      setList(next);
      const ids = new Set(next.items.map(({ id }) => id));
      for (const id of asked.current)
        if (!ids.has(id)) asked.current.delete(id);
      setPictures((now) => {
        const kept = new Map([...now].filter(([id]) => ids.has(id)));
        return kept.size === now.size ? now : kept;
      });
      ask([...ids]);
    },
    [ask],
  );

  useEffect(() => {
    api
      .list()
      .then((next) => {
        if (live.current) take(next);
      })
      .catch((error: unknown) => {
        if (!live.current) return;
        setList({ items: [], keeps: false, note: null });
        setProblem(
          error instanceof Error && error.message
            ? error.message
            : 'Signatures couldn’t be read.',
        );
      });
  }, [api, take]);

  return {
    items: list?.items ?? [],
    keeps: list?.keeps ?? false,
    note: list?.note ?? null,
    pictures,
    read: list !== null,
    problem,
    added: (info) => {
      setProblem('');
      setList((now) =>
        now
          ? {
              ...now,
              items: [...now.items.filter(({ id }) => id !== info.id), info],
            }
          : { items: [info], keeps: false, note: null },
      );
      ask([info.id]);
    },
    remove: async (id) => {
      try {
        const next = await api.remove(id);
        if (live.current) {
          setProblem('');
          take(next);
        }
        return true;
      } catch (error) {
        if (live.current)
          setProblem(
            error instanceof Error && error.message
              ? error.message
              : 'The signature couldn’t be deleted.',
          );
        return false;
      }
    },
  };
}

export function SignPanel({
  signatures,
  placing,
  page,
  carriedFor,
  marks,
  onDeleted,
  api = window.signatures,
}: {
  signatures: Signatures;
  placing: Placing;
  /** The page in view, from 0: where Place on Page puts what is carried. */
  page: number;
  /** A signature as it is picked up to be placed. */
  carriedFor: (info: SignatureInfo) => Carried;
  /** What is offered under the signatures, by their names: a tick, a
   *  cross, text. `holds` tells whether what is carried is this one, when
   *  its kind alone doesn't; `icon` is drawn before its name. */
  marks: readonly {
    label: string;
    carried: Carried;
    holds?: (carrying: Carried) => boolean;
    icon?: ComponentType<IconProps>;
  }[];
  /** A signature was deleted: what was placed of it goes too. */
  onDeleted: (id: string) => void;
  /** Where new signatures are kept: window.signatures, or a stand-in. */
  api?: Pick<SignaturesApi, 'add'>;
}) {
  const [making, setMaking] = useState<'signature' | 'initials' | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const hintId = useId();
  const { items } = signatures;
  const { carrying } = placing;
  const full = items.length >= MAX_SIGNATURES;

  const carryingId =
    carrying?.kind === 'picture' ? carrying.picture : undefined;
  const pick = (info: SignatureInfo) =>
    placing.carry(carryingId === info.id ? null : carriedFor(info));

  const confirmDelete = async (id: string) => {
    setDeleting(null);
    if (carryingId === id) placing.carry(null);
    if (await signatures.remove(id)) onDeleted(id);
  };

  return (
    <>
      <PanelSection title="Signatures">
        {items.length > 0 && (
          <ul className="grid grid-cols-2 gap-1.5">
            {items.map((info) => (
              <li key={info.id} className="group relative">
                {deleting === info.id ? (
                  <div
                    role="alertdialog"
                    aria-label={`Delete ${info.label}`}
                    onKeyDown={(event) => {
                      if (event.key !== 'Escape') return;
                      event.stopPropagation();
                      setDeleting(null);
                    }}
                    className="flex h-full min-h-18 flex-col justify-between gap-1 rounded-lg bg-group p-1.5"
                  >
                    <p className="text-[11px] leading-snug text-ink">
                      Delete “{info.label}”?
                    </p>
                    <div className="flex justify-end gap-0.5">
                      <button
                        type="button"
                        onClick={() => setDeleting(null)}
                        className={`${smallButton} px-1.5`}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        // Focus goes here as it opens, so ↵ deletes and
                        // Esc keeps it.
                        // eslint-disable-next-line jsx-a11y/no-autofocus
                        autoFocus
                        onClick={() => void confirmDelete(info.id)}
                        className="inline-flex h-6.5 cursor-pointer items-center rounded-md bg-red-600 px-1.5 text-[12px] font-semibold text-white hover:opacity-90"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      aria-pressed={carryingId === info.id}
                      aria-describedby={hintId}
                      title={`Place ${info.label}`}
                      onClick={() => pick(info)}
                      className={`flex w-full cursor-pointer flex-col items-stretch gap-1 rounded-lg p-1.5 text-left outline-none hover:bg-ink/5 focus-visible:ring-3 focus-visible:ring-accent ${
                        carryingId === info.id
                          ? 'bg-brand-soft ring-2 ring-brand'
                          : 'ring-1 ring-ink/10'
                      }`}
                    >
                      <span className="grid h-10 place-items-center rounded-md bg-white">
                        {signatures.pictures.get(info.id) ? (
                          <img
                            src={signatures.pictures.get(info.id)}
                            alt=""
                            draggable={false}
                            className="max-h-9 max-w-full object-contain"
                          />
                        ) : null}
                      </span>
                      <span className="truncate text-[12px] text-ink">
                        {info.label}
                      </span>
                    </button>
                    <button
                      type="button"
                      title={`Delete ${info.label}`}
                      aria-label={`Delete ${info.label}`}
                      onClick={() => setDeleting(info.id)}
                      className="absolute top-0.5 right-0.5 grid size-5 cursor-pointer place-items-center rounded-full bg-canvas text-ink-soft opacity-0 shadow-float group-focus-within:opacity-100 group-hover:opacity-100 hover:text-red-600 focus-visible:opacity-100"
                    >
                      <X size={11} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {signatures.read && items.length === 0 && !signatures.problem && (
          <p className="text-[12px] text-ink-soft">
            Draw, type or take your signature from a picture. It can be kept for
            next time.
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={full}
            onClick={() => setMaking('signature')}
            className={`${smallButton} disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent`}
          >
            <Plus size={13} />
            New Signature
          </button>
          <button
            type="button"
            disabled={full}
            onClick={() => setMaking('initials')}
            className={`${smallButton} disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent`}
          >
            <Plus size={13} />
            New Initials
          </button>
        </div>
        {full && (
          <p className="text-[12px] text-ink-soft">
            At most {MAX_SIGNATURES} are kept. Delete one to add another.
          </p>
        )}
        {signatures.problem && (
          <p role="alert" className="text-[12px] text-red-600">
            {signatures.problem}
          </p>
        )}
        {signatures.read && !signatures.keeps && signatures.note && (
          <p className="text-[12px] text-ink-soft">{signatures.note}</p>
        )}
      </PanelSection>

      <PanelSection title="Add">
        <div className="flex flex-wrap gap-1.5">
          {marks.map(({ label, carried, holds, icon }) => {
            const on = carrying
              ? holds
                ? holds(carrying)
                : carrying.kind === carried.kind
              : false;
            const Icon = icon ?? (carried.kind === 'cross' ? X : Check);
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                aria-describedby={hintId}
                onClick={() => placing.carry(on ? null : carried)}
                className={`${smallButton} ${on ? 'bg-brand-soft text-ink ring-2 ring-brand' : 'ring-1 ring-ink/10'}`}
              >
                <Icon size={13} />
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col items-start gap-1">
          <button
            type="button"
            disabled={!carrying}
            onClick={() => placing.placeOnPage(page)}
            className={`${smallButton} disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent`}
          >
            Place on Page
          </button>
          <p id={hintId} className="text-[12px] text-ink-soft">
            {carrying
              ? 'Click where it goes. Esc puts it down.'
              : 'Pick one, then click on the page where it goes.'}
          </p>
        </div>
      </PanelSection>

      {making && (
        <MakeSignature
          api={api}
          keeps={signatures.keeps}
          note={signatures.note}
          making={making}
          onMade={(info) => {
            setMaking(null);
            signatures.added(info);
            // Made to be placed: it is picked up at once.
            placing.carry(carriedFor(info));
          }}
          onCancel={() => setMaking(null)}
        />
      )}
    </>
  );
}
