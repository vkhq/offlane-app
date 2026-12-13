// SPDX-License-Identifier: GPL-3.0-or-later
// Memory experiments, each off unless named in OFFLANE_EXPERIMENT (a comma
// list) when the app is started from a development build. A signed build
// never reads the variable, so nobody's installed Offlane changes because
// of it. Each one is measured on its own before it becomes the app's plain
// behaviour or is removed.

/** The experiments there are, by the name the variable gives them. */
export const EXPERIMENTS = [
  // The launcher's panel is throttled again once it has been hidden a while.
  'throttle-hidden',
  // The launcher's panel and the pill drop their material while hidden.
  'bare-hidden',
  // The pill's window is let go of once no run has shown it for a while.
  'pill-on-demand',
] as const;

export type Experiment = (typeof EXPERIMENTS)[number];

/** The longest value read, so a runaway variable is never split and kept. */
const MAX_LENGTH = 200;

/**
 * Which experiments a variable's value turns on: none in a packaged build,
 * whatever it says. Names are matched whole, ignoring case and spaces;
 * unknown names are returned apart, so a typo can be reported rather than
 * taken quietly for the plain app.
 */
export function experimentsOf(
  value: string | undefined,
  packaged: boolean,
): { on: ReadonlySet<Experiment>; unknown: string[] } {
  const on = new Set<Experiment>();
  const unknown: string[] = [];
  if (packaged || typeof value !== 'string' || value.length > MAX_LENGTH) {
    return { on, unknown };
  }
  for (const part of value.split(',')) {
    const name = part.trim().toLowerCase();
    if (!name) continue;
    if ((EXPERIMENTS as readonly string[]).includes(name)) {
      on.add(name as Experiment);
    } else unknown.push(name);
  }
  return { on, unknown };
}

let read: ReadonlySet<Experiment> | null = null;

/**
 * Whether an experiment is on in this run of the app. The variable is read
 * once, the first time any is asked about; `packaged` is Electron's
 * `app.isPackaged`, passed in so this module needs no Electron.
 */
export function experimentOn(
  name: Experiment,
  packaged: boolean,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!read) {
    const { on, unknown } = experimentsOf(env.OFFLANE_EXPERIMENT, packaged);
    if (unknown.length > 0) {
      console.warn(
        `[experiments] Not known, so left off: ${unknown.join(', ')}.`,
      );
    }
    if (on.size > 0) console.log(`[experiments] On: ${[...on].join(', ')}.`);
    read = on;
  }
  return read.has(name);
}
