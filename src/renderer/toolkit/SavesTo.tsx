import { useEffect, useState } from 'react';

import type { SavedFile } from 'offlane-core/shared/types';
import { type SavesToAsk, savesToLine } from '../../shared/savesTo';
import {
  LAUNCHER_GROUP,
  SAVE_RESULTS_SECTION,
} from '../settings/launcher/group';
import { onBack, openSettings } from '../settingsModal';

/** What a tool's page runs on, as it asks where its results will go. */
export type SavesToInputs = SavesToAsk<File | SavedFile>;

/** The same inputs give the same key, so the core is asked again only once
 *  they change. A file dropped is known by its name, size and age; a saved
 *  one by its token. */
function keyOf(ask: SavesToInputs): string {
  return JSON.stringify([
    ask.files.map((file) =>
      file instanceof File
        ? [file.name, file.size, file.lastModified]
        : file.token,
    ),
    ask.links,
    ask.outputs ?? [],
  ]);
}

/**
 * The line by a Run button that says where its results will be saved, as
 * the core answers for these inputs (see shared/savesTo.ts); null while it
 * isn't known, when there is nothing to run on, or when it can't be told.
 * Asked again as the inputs change, and as Settings closes or the window
 * comes forward, when Save Results may have been changed.
 *
 * `toolId` null asks where any tool's results would go: a page whose work
 * isn't a tool's run, such as a download.
 */
export function useSavesTo(
  toolId: string | null,
  ask: SavesToInputs | null,
): string | null {
  const [line, setLine] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => onBack(() => setAsked((count) => count + 1)), []);
  const empty =
    !ask ||
    ask.files.length + ask.links.length + (ask.outputs?.length ?? 0) === 0;
  const key = empty ? null : keyOf(ask);
  useEffect(() => {
    if (key === null || !ask || !window.savesTo) {
      setLine(null);
      return;
    }
    let current = true;
    window.savesTo
      .tools(toolId, ask)
      .then((targets) => {
        if (current) setLine(savesToLine(targets));
      })
      .catch(() => {
        // Not known, so nothing is said: never a place that may be wrong.
        if (current) setLine(null);
      });
    return () => {
      current = false;
    };
    // Only when the inputs, by their key, or the setting may have changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, key, asked]);
  return line;
}

/**
 * The line itself, under a Run button, which names it in its description
 * (`id`). A plain link to Settings › Launcher › Save Results, where the
 * place is chosen; plain words where there is no launcher, and so no such
 * setting to show. One line, cut short in a narrow window rather than
 * crowding the button, its whole text in its tooltip.
 */
export function SavesToLine({
  id,
  line,
  className = '',
}: {
  id: string;
  line: string;
  /** Where it sits by its button: a margin, its alignment. */
  className?: string;
}) {
  if (!window.launcherSettings) {
    return (
      <p
        id={id}
        title={line}
        className={`max-w-full truncate text-[12px] text-ink-soft ${className}`}
      >
        {line}
      </p>
    );
  }
  return (
    <button
      id={id}
      type="button"
      title={line}
      onClick={() => openSettings(LAUNCHER_GROUP, SAVE_RESULTS_SECTION)}
      className={`max-w-full truncate text-[12px] text-ink-soft underline-offset-2 hover:text-ink hover:underline ${className}`}
    >
      {line}
    </button>
  );
}
