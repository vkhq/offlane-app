// The Desk as a tool's page uses it: files it refuses are said with the
// tools that could take them instead, and What's Next? offers the tools
// that take what a run made, which only the app, knowing every tool, can
// offer. The bench shows the Desk without them.

import type { FileKind } from 'offlane-core/shared/fileKinds';
import { useConnectedIds } from '../../toolkit/jobs';
import { Refused } from '../../toolkit/Refused';
import { tools } from '../../tools';
import { Desk, type DeskProps } from './Desk';

export function ToolDesk(props: Omit<DeskProps, 'Refusal' | 'nextTools'>) {
  const connected = useConnectedIds();
  // Those that can run now, by name, once that is known.
  const nextTools = (kind: FileKind) =>
    tools
      .filter(
        (tool) =>
          tool.accepts?.includes(kind) &&
          (connected === null || connected.includes(tool.id)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ id, name }) => ({ id, name }));
  return <Desk {...props} Refusal={Refused} nextTools={nextTools} />;
}
