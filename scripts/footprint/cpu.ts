// SPDX-License-Identifier: GPL-3.0-or-later
// What the launchers' bench decides about CPU, kept apart from what it does
// so tests can check it: each process's CPU time as `ps -o time` gives it,
// the average use between two readings, and the times a process woke the
// CPU from idle as `top -stats idlew` gives them. The bench (compare.ts)
// reads both at the start and the end of a stretch and lines them up here.
import { type Named } from './measure';

/**
 * Seconds of CPU time from `ps`'s TIME column: [[dd-]hh:]mm:ss with
 * hundredths, as macOS writes it ("0:01.23", "12:34.56", "1:02:03.45",
 * "2-01:02:03"). Null for anything else.
 */
export function psSeconds(text: string): number | null {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(
    text.trim(),
  );
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  const value =
    Number(days ?? 0) * 86_400 +
    Number(hours ?? 0) * 3600 +
    Number(minutes) * 60 +
    Number(seconds);
  return Number.isFinite(value) ? value : null;
}

/** Each process's CPU time in seconds, from `ps -o pid=,time= -p …`. */
export function parsePsTimes(text: string): Map<number, number> {
  const times = new Map<number, number>();
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+)\s+(\S+)\s*$/.exec(line);
    if (!match) continue;
    const seconds = psSeconds(match[2]);
    if (seconds !== null) times.set(Number(match[1]), seconds);
  }
  return times;
}

/** A count as top writes it: digits, maybe with K or M, maybe with a + or
 *  - after it for the way it moved. */
function topCount(text: string): number | null {
  const match = /^(\d+(?:\.\d+)?)([KM]?)[+-]?$/.exec(text.trim());
  if (!match) return null;
  const scale = match[2] === 'K' ? 1000 : match[2] === 'M' ? 1_000_000 : 1;
  return Number(match[1]) * scale;
}

/**
 * Each process's idle wakeups from `top -l 1 -c e -stats pid,idlew`: a
 * heading line, then a pid and a count a line. With `-c e` the counts are
 * the process's own since it started, so two readings can be subtracted.
 */
export function parseTopIdlew(text: string): Map<number, number> {
  const counts = new Map<number, number>();
  let table = false;
  for (const line of text.split('\n')) {
    const words = line.trim().split(/\s+/);
    if (words[0] === 'PID' && words[1]?.startsWith('IDLEW')) {
      table = true;
      continue;
    }
    if (!table || words.length !== 2 || !/^\d+\*?$/.test(words[0])) continue;
    const count = topCount(words[1]);
    if (count !== null) counts.set(Number.parseInt(words[0], 10), count);
  }
  return counts;
}

/** One name's use over a stretch: the average CPU in percent of one core,
 *  the CPU time it took, and its idle wakeups a second, where known. */
export type Use = { percent: number; seconds: number; wakeups: number | null };

/** Every name's use and the total, between two readings `seconds` apart. */
export type UseByName = { byName: Record<string, Use>; total: Use };

/**
 * The use of the named processes between the readings at the start and at
 * the end of a stretch of `seconds`. A process in only one reading (it
 * started or ended in between) is left out, as a time it took can't be
 * known; so is a reading that went backwards (a pid reused). Wakeups are
 * null for a name with none of its processes in both of top's readings.
 */
export function useBetween(
  named: readonly Named[],
  times: { start: Map<number, number>; end: Map<number, number> },
  wakeups: { start: Map<number, number>; end: Map<number, number> } | null,
  seconds: number,
): UseByName {
  const byName: Record<string, Use> = {};
  const total: Use = { percent: 0, seconds: 0, wakeups: null };
  if (!(seconds > 0)) return { byName, total };
  for (const { pid, name } of named) {
    const from = times.start.get(pid);
    const to = times.end.get(pid);
    if (from === undefined || to === undefined || to < from) continue;
    const use = (byName[name] ??= { percent: 0, seconds: 0, wakeups: null });
    use.seconds += to - from;
    use.percent = (use.seconds / seconds) * 100;
    total.seconds += to - from;
    const woke = wakeups?.start.get(pid);
    const woken = wakeups?.end.get(pid);
    if (woke !== undefined && woken !== undefined && woken >= woke) {
      const rate = (woken - woke) / seconds;
      use.wakeups = (use.wakeups ?? 0) + rate;
      total.wakeups = (total.wakeups ?? 0) + rate;
    }
  }
  total.percent = (total.seconds / seconds) * 100;
  return { byName, total };
}
