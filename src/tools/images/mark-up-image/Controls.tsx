import { type ReactNode, useRef } from 'react';

import {
  ArrowUpRight,
  Blur,
  ChevronDown,
  Cover,
  Crop,
  Frame,
  Highlighter,
  Minus,
  MousePointer,
  Oval,
  PenLine,
  Plus,
  Redo2,
  SelectMenu,
  Slash,
  Square,
  StepNumber,
  Trash,
  Type,
  Undo2,
  type AppIcon,
} from '../../ui';
import {
  type Backdrop,
  CORNERS,
  FILLS,
  SHADOWS,
  SHADOW_NAMES,
  SHAPES,
  SHAPE_NAMES,
  SPACES,
  stopsOf,
} from 'offlane-core/shared/images/backdrop';
import { TOOLS, type Tool } from '../../../shared/markup/keys';
import { COLOURS, SIZES } from '../../../shared/markup/look';
import { TOOL_NAMES, toolTip } from '../../../shared/markup/words';

const toolIcons: Record<Tool, AppIcon> = {
  select: MousePointer,
  arrow: ArrowUpRight,
  line: Slash,
  box: Square,
  oval: Oval,
  pen: PenLine,
  highlighter: Highlighter,
  text: Type,
  step: StepNumber,
  blur: Blur,
  cover: Cover,
  crop: Crop,
};

/** A button in a capsule of the bar. Keeps focus off itself, so the
 *  picture keeps the keyboard while tools are clicked. */
function BarButton({
  label,
  tip,
  pressed,
  disabled = false,
  onClick,
  children,
  expanded,
}: {
  label: string;
  tip?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      title={tip ?? label}
      onMouseDown={(event) => event.preventDefault()}
      disabled={disabled}
      onClick={onClick}
      className={`grid size-8 shrink-0 place-items-center rounded-full transition-colors disabled:text-ink-faint ${pressed ? 'bg-raised text-brand-text shadow-sm' : 'text-ink hover:bg-canvas/60 disabled:hover:bg-transparent'}`}
    >
      {children}
    </button>
  );
}

/** A row of buttons in one capsule, as under Rotate's video. */
const capsule =
  'flex items-center gap-0.5 rounded-full bg-linear-to-b from-group to-field p-1 shadow-lift';

/** The tools, then undo, redo, delete, the zoom and the backdrop. */
export function ToolBar({
  tool,
  onTool,
  locked,
  canUndo,
  canRedo,
  canDelete,
  onUndo,
  onRedo,
  onDelete,
  zoom,
  onZoom,
  backdropShown,
  onBackdrop,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  locked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canDelete: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDelete: () => void;
  zoom: number;
  onZoom: (by: 1 | -1 | 0) => void;
  backdropShown: boolean;
  onBackdrop: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <div role="toolbar" aria-label="Mark Up Tools" className={capsule}>
        {TOOLS.map((one) => {
          const Icon = toolIcons[one];
          return (
            <BarButton
              key={one}
              label={TOOL_NAMES[one]}
              tip={toolTip(one)}
              pressed={tool === one}
              disabled={locked}
              onClick={() => onTool(one)}
            >
              <Icon size={18} />
            </BarButton>
          );
        })}
      </div>
      <div className={capsule}>
        <BarButton
          label="Undo"
          tip="Undo (⌘Z)"
          disabled={locked || !canUndo}
          onClick={onUndo}
        >
          <Undo2 size={18} />
        </BarButton>
        <BarButton
          label="Redo"
          tip="Redo (⇧⌘Z)"
          disabled={locked || !canRedo}
          onClick={onRedo}
        >
          <Redo2 size={18} />
        </BarButton>
        <BarButton
          label="Delete Mark"
          tip="Delete Mark (⌫)"
          disabled={locked || !canDelete}
          onClick={onDelete}
        >
          <Trash size={18} />
        </BarButton>
      </div>
      <div className={capsule}>
        <BarButton
          label="Zoom Out"
          tip="Zoom Out (⌘−)"
          onClick={() => onZoom(-1)}
        >
          <Minus size={18} />
        </BarButton>
        <button
          type="button"
          title="Zoom to Fit (⌘0)"
          aria-label={`Zoom ${Math.round(zoom * 100)}%. Zoom to Fit`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onZoom(0)}
          className="h-8 min-w-12 rounded-full px-1.5 text-[12px] font-medium text-ink tabular-nums hover:bg-canvas/60"
        >
          {Math.round(zoom * 100)}%
        </button>
        <BarButton label="Zoom In" tip="Zoom In (⌘+)" onClick={() => onZoom(1)}>
          <Plus size={18} />
        </BarButton>
      </div>
      <div className={capsule}>
        <BarButton
          label="Backdrop"
          tip="Backdrop: space, corners and a shadow round the picture"
          pressed={backdropShown}
          expanded={backdropShown}
          disabled={locked}
          onClick={onBackdrop}
        >
          <Frame size={18} />
        </BarButton>
      </div>
    </div>
  );
}

/** A pop-up of choices, its name above what is chosen, as the options
 *  bar shows them. */
function MenuChoice({
  label,
  value,
  choices,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  choices: [string, string][];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const shown = choices.find(([one]) => one === value)?.[1] ?? value;
  return (
    <SelectMenu
      label={label}
      hint={`${label}: ${shown}`}
      value={value}
      choices={choices}
      disabled={disabled}
      onChange={onChange}
      className="flex cursor-default flex-col items-start rounded-[12px] px-2.5 py-1.5 text-left whitespace-nowrap enabled:hover:bg-ink/[0.07] aria-expanded:bg-ink/[0.12] disabled:opacity-50"
    >
      <span className="flex items-center gap-1 text-[12px] leading-4 font-medium text-ink">
        {label}
        <ChevronDown
          size={12}
          strokeWidth={2.25}
          className="shrink-0 text-ink-faint"
        />
      </span>
      <span className="text-[12px] leading-4 text-ink-soft">{shown}</span>
    </SelectMenu>
  );
}

/** A round swatch that picks a colour or a fill, ticked when chosen. */
function Swatch({
  name,
  checked,
  disabled,
  background,
  onPick,
}: {
  name: string;
  checked: boolean;
  disabled: boolean;
  /** Drawn behind it: a colour or a gradient. */
  background: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={name}
      title={name}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      className={`size-6 shrink-0 rounded-full ring-1 ring-ink/15 ring-inset transition-shadow disabled:opacity-50 ${checked ? 'outline-2 outline-offset-2 outline-accent' : ''} focus-visible:focus-ring`}
      style={{ background }}
    />
  );
}

/** A swatch that opens the system's colour picker, for a colour of the
 *  person's own. */
function OwnColour({
  label,
  value,
  checked,
  disabled,
  onPick,
}: {
  label: string;
  value: string;
  checked: boolean;
  disabled: boolean;
  onPick: (hex: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <label
      title={label}
      className={`relative size-6 shrink-0 overflow-hidden rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] ring-1 ring-ink/15 ring-inset ${checked ? 'outline-2 outline-offset-2 outline-accent' : ''} has-[:focus-visible]:focus-ring ${disabled ? 'opacity-50' : ''}`}
    >
      <input
        ref={input}
        type="color"
        aria-label={label}
        disabled={disabled}
        value={value}
        onChange={(event) => onPick(event.target.value.toLowerCase())}
        className="absolute inset-0 size-full cursor-default opacity-0"
      />
    </label>
  );
}

/** The colour and size of the marks made next, or of the one picked. */
export function StyleBar({
  colour,
  size,
  showSize,
  disabled,
  onColour,
  onSize,
  note,
}: {
  colour: string;
  size: string;
  showSize: boolean;
  disabled: boolean;
  onColour: (hex: string) => void;
  onSize: (name: string) => void;
  /** A line under it, as Blur's. */
  note?: string;
}) {
  const own = !COLOURS.some((one) => one.hex === colour);
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <div
          role="radiogroup"
          aria-label="Colour"
          className="flex items-center gap-2"
        >
          {COLOURS.map((one) => (
            <Swatch
              key={one.hex}
              name={one.name}
              checked={one.hex === colour}
              disabled={disabled}
              background={one.hex}
              onPick={() => onColour(one.hex)}
            />
          ))}
          <OwnColour
            label="Other Colour…"
            value={colour}
            checked={own}
            disabled={disabled}
            onPick={onColour}
          />
        </div>
        {showSize && (
          <MenuChoice
            label="Size"
            value={size}
            choices={SIZES.map(({ name }) => [name, name])}
            disabled={disabled}
            onChange={onSize}
          />
        )}
      </div>
      {note && (
        <p role="note" className="px-2 text-center text-[12px] text-ink-soft">
          {note}
        </p>
      )}
    </div>
  );
}

/** The CSS for a fill's swatch: its colour, or its gradient. */
const fillBackground = (fill: string) => {
  const stops = stopsOf(fill);
  return stops.length === 1
    ? stops[0]
    : `linear-gradient(135deg, ${stops.join(', ')})`;
};

/** A named choice's name for a number it holds (Space, Corners). */
const nameOf = (table: Readonly<Record<string, number>>, value: number) =>
  Object.keys(table).find((name) => table[name] === value) ?? String(value);

/**
 * The backdrop's choices: a fill of our own or a colour, the shape, room
 * round the picture, its corners and its shadow, as Add Backdrop offers
 * them; and Remove, which takes it away.
 */
export function BackdropBar({
  backdrop,
  disabled,
  onChange,
  onRemove,
  note,
}: {
  backdrop: Backdrop;
  disabled: boolean;
  onChange: (backdrop: Backdrop) => void;
  onRemove: () => void;
  note: string;
}) {
  const own = !FILLS.some((one) => one.id === backdrop.fill);
  const set = (patch: Partial<Backdrop>) => onChange({ ...backdrop, ...patch });
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <div
          role="radiogroup"
          aria-label="Backdrop"
          className="flex items-center gap-2"
        >
          {FILLS.map((one) => (
            <Swatch
              key={one.id}
              name={one.name}
              checked={one.id === backdrop.fill}
              disabled={disabled}
              background={fillBackground(one.id)}
              onPick={() => set({ fill: one.id })}
            />
          ))}
          <OwnColour
            label="Backdrop Colour…"
            value={own ? backdrop.fill : '#ffffff'}
            checked={own}
            disabled={disabled}
            onPick={(hex) => set({ fill: hex })}
          />
        </div>
        <div className="flex items-center">
          <MenuChoice
            label="Shape"
            value={backdrop.shape}
            choices={SHAPES.map((one) => [one, SHAPE_NAMES[one]])}
            disabled={disabled}
            onChange={(value) => set({ shape: value as Backdrop['shape'] })}
          />
          <MenuChoice
            label="Space"
            value={nameOf(SPACES, backdrop.space)}
            choices={Object.keys(SPACES).map((name) => [name, name])}
            disabled={disabled}
            onChange={(name) => set({ space: SPACES[name] })}
          />
          <MenuChoice
            label="Corners"
            value={nameOf(CORNERS, backdrop.corners)}
            choices={Object.keys(CORNERS).map((name) => [name, name])}
            disabled={disabled}
            onChange={(name) => set({ corners: CORNERS[name] })}
          />
          <MenuChoice
            label="Shadow"
            value={backdrop.shadow}
            choices={SHADOWS.map((one) => [one, SHADOW_NAMES[one]])}
            disabled={disabled}
            onChange={(value) => set({ shadow: value as Backdrop['shadow'] })}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={onRemove}
            className="h-7 rounded-lg px-2.5 text-[12px] font-medium text-ink-soft hover:bg-ink/[0.07] disabled:opacity-50"
          >
            Remove Backdrop
          </button>
        </div>
      </div>
      {note && (
        <p role="note" className="px-2 text-center text-[12px] text-ink-soft">
          {note}
        </p>
      )}
    </div>
  );
}
