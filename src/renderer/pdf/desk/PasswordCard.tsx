// The card a password tool's screen is: centred over the work, 440 px wide,
// with the fields a password is typed in. Add Password's card asks for a
// new password twice, says how strong it looks, can suggest one, says that
// nobody can get in without it, and, under More, what anyone who opens the
// file may do.
//
// What is typed is held only in the card's own state: never with the tab,
// History or a run. It is let go of once the file is saved, when the page
// goes, and after five minutes without a key pressed in it.

import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import type { Limits } from '../../../shared/pdf/jobs';
import {
  CANT_RECOVER,
  CLEAR_AFTER_MS,
  SOME_APPS_IGNORE,
  evenly,
  repeatWords,
  strengthOf,
  suggestPassword,
} from '../../../shared/pdf/lock';
import { ChevronRight, Info, Lock } from '../../components/icons';
import { Switch } from '../../components/settingsParts';
import { smallButton } from '../../toolkit/styles';

/**
 * Text typed in a card's password fields, `count` of them, kept only here:
 * all of it is let go of together after `CLEAR_AFTER_MS` without a change
 * to any, and with the page. Gives the texts, a way to change one, and a
 * way to clear them all at once.
 */
export function useSecretTexts(count: number): {
  texts: readonly string[];
  set: (at: number, text: string) => void;
  clear: () => void;
} {
  const empty = () => Array.from({ length: count }, () => '');
  const [texts, setTexts] = useState<readonly string[]>(empty);
  const typed = texts.some((text) => text !== '');
  useEffect(() => {
    if (!typed) return;
    const timer = setTimeout(() => setTexts(empty()), CLEAR_AFTER_MS);
    return () => clearTimeout(timer);
    // The clock starts again with every change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texts]);
  return {
    texts,
    set: (at, text) =>
      setTexts((now) => now.map((was, i) => (i === at ? text : was))),
    clear: () => setTexts((now) => (now.some(Boolean) ? empty() : now)),
  };
}

/** The card itself, centred in the work and scrolling with it if the
 *  window is short. ↵ in it is the card's to handle (`onSubmit`). */
export function PasswordCard({
  title,
  label,
  onSubmit,
  children,
}: {
  /** In Title Case: "Add a Password". */
  title: string;
  /** What a screen reader calls it: "Add a password to Lease.pdf". */
  label: string;
  onSubmit?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full overflow-y-auto p-6">
      <form
        aria-label={label}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit?.();
        }}
        className="m-auto flex w-110 max-w-full flex-col gap-4 rounded-xl bg-canvas p-6 shadow-float"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-group text-ink-soft">
            <Lock size={17} />
          </span>
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        </div>
        {children}
      </form>
    </div>
  );
}

/** One password field, with a label over it, and anything to its right
 *  inside its box (Show). */
export function PasswordField({
  label,
  value,
  onChange,
  shown,
  invalid = false,
  describedBy,
  fieldRef,
  autoFocus = false,
  after,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Shown as typed rather than as dots. */
  shown: boolean;
  invalid?: boolean;
  describedBy?: string;
  fieldRef?: Ref<HTMLInputElement>;
  autoFocus?: boolean;
  after?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12px] font-medium text-ink-soft">
        {label}
      </label>
      <div className="flex h-8 items-center rounded-lg bg-group pr-1 focus-within:ring-3 focus-within:ring-accent/50">
        <input
          ref={fieldRef}
          id={id}
          type={shown ? 'text' : 'password'}
          value={value}
          // Nothing offers to remember, correct or finish what is typed.
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          // The card is the whole screen, and typing is all it is for.
          autoFocus={autoFocus}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent pl-2.5 text-[13px] outline-none select-text"
        />
        {after}
      </div>
    </div>
  );
}

/** The colour of each of the strength bar's three parts, by strength;
 *  the words beside it say the same, so colour is never all there is. */
const BAR: Record<string, readonly string[]> = {
  none: ['bg-field', 'bg-field', 'bg-field'],
  weak: ['bg-red-600', 'bg-field', 'bg-field'],
  fair: ['bg-amber-500', 'bg-amber-500', 'bg-field'],
  strong: ['bg-green-600', 'bg-green-600', 'bg-green-600'],
};

/** How strong a password looks: a bar in three parts, and the words. */
function StrengthLine({ id, password }: { id: string; password: string }) {
  const { level, words } = strengthOf(password);
  return (
    <div className="flex items-center gap-2">
      <div aria-hidden className="flex w-16 shrink-0 gap-0.5">
        {BAR[level].map((colour, at) => (
          <span key={at} className={`h-1 flex-1 rounded-full ${colour}`} />
        ))}
      </div>
      <p
        id={id}
        aria-live="polite"
        className="min-h-4 text-[12px] text-ink-soft"
      >
        {words}
      </p>
    </div>
  );
}

/** One limit, as a switch that allows it; off and still when the PDF
 *  already limits it, as a copy keeps that. */
function LimitRow({
  label,
  allowed,
  already,
  onChange,
}: {
  label: string;
  allowed: boolean;
  already: boolean;
  onChange: (allowed: boolean) => void;
}) {
  return (
    <div className="flex h-8 items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-ink">{label}</p>
        {already && (
          <p className="text-[11px] text-ink-faint">
            Already limited in this PDF.
          </p>
        )}
      </div>
      <Switch
        label={label}
        checked={allowed && !already}
        disabled={already}
        onChange={onChange}
      />
    </div>
  );
}

/** A whole number below `below`, from the system's strong source. */
const strongRandom = (below: number) =>
  evenly(below, (into) => crypto.getRandomValues(into));

/**
 * Add Password's card: the new password with Show, how strong it looks,
 * Suggest, the same again, the line that nothing can get in without it,
 * and the limits under More. `had` is what the PDF already limits, by
 * its own word: true where it is limited.
 */
export function NewPasswordCard({
  name,
  password,
  repeat,
  onPassword,
  onRepeat,
  limits,
  onLimits,
  had,
  more,
  onMore,
}: {
  /** The PDF's name, for screen readers. */
  name: string;
  password: string;
  repeat: string;
  onPassword: (text: string) => void;
  onRepeat: (text: string) => void;
  limits: Limits;
  onLimits: (limits: Limits) => void;
  had: Limits;
  more: boolean;
  onMore: (open: boolean) => void;
}) {
  const strengthId = useId();
  const repeatId = useId();
  const moreId = useId();
  const [shown, setShown] = useState(false);
  const repeatField = useRef<HTMLInputElement>(null);
  const mismatch = repeatWords(password, repeat);

  const suggest = () => {
    const made = suggestPassword(strongRandom);
    onPassword(made);
    onRepeat(made);
    // Shown, so it can be read and kept somewhere safe.
    setShown(true);
  };

  return (
    <PasswordCard
      title="Add a Password"
      label={`Add a password to ${name}`}
      // ↵ in the first field goes on to the second; the main button saves.
      onSubmit={() => {
        if (document.activeElement !== repeatField.current) {
          repeatField.current?.focus();
        }
      }}
    >
      <div className="flex flex-col gap-1.5">
        <PasswordField
          label="New Password"
          value={password}
          onChange={onPassword}
          shown={shown}
          describedBy={strengthId}
          autoFocus
          after={
            <button
              type="button"
              aria-pressed={shown}
              onClick={() => setShown((now) => !now)}
              className={smallButton}
            >
              {shown ? 'Hide' : 'Show'}
            </button>
          }
        />
        <div className="flex items-center justify-between gap-2">
          <StrengthLine id={strengthId} password={password} />
          <button type="button" onClick={suggest} className={smallButton}>
            Suggest
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <PasswordField
          label="Repeat Password"
          value={repeat}
          onChange={onRepeat}
          shown={shown}
          invalid={mismatch !== ''}
          describedBy={repeatId}
          fieldRef={repeatField}
        />
        <p
          id={repeatId}
          aria-live="polite"
          className="min-h-4 text-[12px] text-red-600"
        >
          {mismatch}
        </p>
      </div>
      <p className="flex gap-2 rounded-lg bg-group px-3 py-2 text-[12px] text-ink">
        <Info size={14} className="mt-px shrink-0 text-ink-soft" />
        {CANT_RECOVER}
      </p>
      <div className="flex flex-col gap-1">
        <button
          type="button"
          aria-expanded={more}
          aria-controls={moreId}
          onClick={() => onMore(!more)}
          className={`${smallButton} self-start -ml-2`}
        >
          <ChevronRight
            size={13}
            className={`transition-transform duration-150 motion-reduce:transition-none ${
              more ? 'rotate-90' : ''
            }`}
          />
          More
        </button>
        {more && (
          <div id={moreId} className="flex flex-col gap-0.5">
            <LimitRow
              label="Allow Printing"
              allowed={limits.print}
              already={had.print}
              onChange={(print) => onLimits({ ...limits, print })}
            />
            <LimitRow
              label="Allow Copying"
              allowed={limits.copy}
              already={had.copy}
              onChange={(copy) => onLimits({ ...limits, copy })}
            />
            <LimitRow
              label="Allow Editing"
              allowed={limits.edit}
              already={had.edit}
              onChange={(edit) => onLimits({ ...limits, edit })}
            />
            <p className="pt-1 text-[12px] text-ink-faint">
              {SOME_APPS_IGNORE}
            </p>
          </div>
        )}
      </div>
    </PasswordCard>
  );
}
