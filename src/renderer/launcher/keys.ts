/** How far a key moves the selection: ↑/↓, or Ctrl-P/Ctrl-N as in Emacs and
 *  macOS text fields. Wraps around at either end. */
export function keyStep(event: React.KeyboardEvent): number {
  const plain = !event.metaKey && !event.altKey && !event.shiftKey;
  if (!plain) return 0;
  if (event.ctrlKey) {
    if (event.key === 'n') return 1;
    if (event.key === 'p') return -1;
    return 0;
  }
  if (event.key === 'ArrowDown') return 1;
  if (event.key === 'ArrowUp') return -1;
  return 0;
}
