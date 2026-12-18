// SPDX-License-Identifier: GPL-3.0-or-later
// The page's half of the folder screens' trace (see shared/folderTrace.ts):
// a moment is sent to main only while the trace is on, which the preload
// says by giving `trace` at all. Otherwise this does nothing.
import type { FolderTraceEvent } from '../../../shared/folderTrace';

/** Reports `event`, with a word of the app's own as `detail`. */
export function folderTrace(event: FolderTraceEvent, detail?: string): void {
  if (typeof window === 'undefined') return;
  const trace = window.offlaneFolder?.trace;
  if (!trace) return;
  try {
    trace(detail === undefined ? { event } : { event, detail });
  } catch {
    // A trace that can't be sent changes nothing the person sees.
  }
}
