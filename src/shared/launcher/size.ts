// The launcher panel's size. No Electron, Node or React imports, so the
// unit tests can load it.

/** The panel's width. */
export const PANEL_WIDTH = 750;

/** The search row's height: the panel is never shorter than that. */
export const PANEL_MIN_HEIGHT = 56;

/** The tallest the panel grows, as a share of the display's work area. */
export const PANEL_MAX_SHARE = 0.7;

/**
 * The height to give the panel when its page asks for `requested` pixels,
 * on a display whose work area is `workAreaHeight` tall: a whole number,
 * at least the search row and at most 70% of the work area. Null when the
 * request isn't a finite number, so main can ignore it.
 */
export function clampPanelHeight(
  requested: unknown,
  workAreaHeight: number,
): number | null {
  if (typeof requested !== 'number' || !Number.isFinite(requested)) {
    return null;
  }
  const max = Math.max(
    PANEL_MIN_HEIGHT,
    Math.floor(workAreaHeight * PANEL_MAX_SHARE),
  );
  return Math.min(max, Math.max(PANEL_MIN_HEIGHT, Math.round(requested)));
}
