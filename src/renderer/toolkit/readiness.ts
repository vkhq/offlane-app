// Tools that can't run yet ("Coming soon"), as every list of tools in the
// window shows them. Which are ready is the launcher's one notion of it
// (readyToolIds). Plain logic, no React, so the unit tests load it.

/** A tool in a list, and whether it is shown as coming soon. */
export type Listed<T> = { tool: T; soon: boolean };

/**
 * `tools` with those not ready marked, after the ready ones, each keeping
 * its order. While which are ready isn't known (`ready` null), nothing is
 * marked or moved, so a list never jumps about as the app starts.
 */
export function soonLast<T extends { id: string }>(
  tools: readonly T[],
  ready: ReadonlySet<string> | null,
): Listed<T>[] {
  const listed = tools.map((tool) => ({
    tool,
    soon: ready !== null && !ready.has(tool.id),
  }));
  return [
    ...listed.filter((entry) => !entry.soon),
    ...listed.filter((entry) => entry.soon),
  ];
}

/** Only the ready ones; all of them while that isn't known. */
export const readyOnly = <T extends { id: string }>(
  tools: readonly T[],
  ready: ReadonlySet<string> | null,
) => (ready === null ? [...tools] : tools.filter((tool) => ready.has(tool.id)));

/** What a page that can't run says, and its button's reason. */
export const notReadyNote = (name: string) =>
  `${name} isn’t ready yet. It’s coming soon.`;

/** The label beside a tool that isn't ready. */
export const COMING_SOON = 'Coming soon';

/**
 * What holds a tool's button, if anything. A tool with no back end yet is
 * coming soon, whatever the Mac; otherwise the Mac's reason, if it can't
 * run here (or isn't known yet). Null when it can run.
 */
export function heldBy<R>(
  name: string,
  soon: boolean,
  reason: R | null,
): { kind: 'soon'; note: string } | { kind: 'mac'; reason: R } | null {
  if (soon) return { kind: 'soon', note: notReadyNote(name) };
  return reason ? { kind: 'mac', reason } : null;
}
