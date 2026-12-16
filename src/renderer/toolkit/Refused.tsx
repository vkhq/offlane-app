import { useContext } from 'react';

import { openInstead } from '../../shared/acceptFiles';
import { readyToolIds } from 'offlane-core/shared/launcher/fileTools';
import type { ToolInfo } from 'offlane-core/shared/launcher/fileTools';
import { OpenSeededContext } from '../tabState';
import { tools } from '../tools';
import { type Item, nameOf } from './DropZone';
import { useConnectedIds } from './jobs';
import { smallButton } from './styles';

/** The tools that take files, as the launcher knows them. */
const fileTools: ToolInfo[] = tools.flatMap((tool) =>
  tool.accepts?.length ? [{ ...tool, accepts: tool.accepts }] : [],
);

/**
 * Files a tool refused for their kind, with nothing else added: what is
 * wrong with them, and a button for each tool that can take them instead
 * (up to three), which opens it in a new tab with them already added.
 */
export function Refused({
  note,
  files,
  toolId,
}: {
  note: string;
  files: Item[];
  toolId: string;
}) {
  const openSeeded = useContext(OpenSeededContext);
  const connected = useConnectedIds() ?? [];
  const ready = new Set(readyToolIds(tools, connected));
  const names = files.flatMap((file) => nameOf(file) ?? []);
  const instead = openInstead(names, fileTools, ready, [], toolId);
  return (
    // Centred, as the notice it stands for is, with its buttons under the
    // middle of what it says rather than at its left.
    <div
      role="status"
      className="flex flex-col items-center gap-2 px-1 text-center"
    >
      <p className="text-xs text-ink-soft">{note}</p>
      {instead.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {instead.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() =>
                openSeeded(`/${tool.id}`, { items: files, opened: true })
              }
              className={smallButton}
            >
              Open in {tool.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
