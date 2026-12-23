/**
 * Puts the focus in a list after what had it has gone (a row deleted, an
 * editor closed), so the keys carry on from there and not from the start
 * of the page: on the first of the rows `ids` that `box` still holds (each
 * marked `data-row`), else on the button that makes a new one (marked
 * `data-new-row`). Focus that has gone somewhere since stays there.
 */
export function focusRow(
  box: HTMLElement | null,
  ids: readonly (string | null)[],
) {
  const now = document.activeElement;
  if (!box || (now && now !== document.body)) return;
  const rows = [...box.querySelectorAll<HTMLElement>('[data-row]')];
  const row = ids
    .map((id) => rows.find((one) => one.getAttribute('data-row') === id))
    .find((found) => found !== undefined);
  (row ?? box.querySelector<HTMLElement>('[data-new-row]'))?.focus();
}
