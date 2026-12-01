// The Desk as a tool's page uses it: files it refuses are said with the
// tools that could take them instead, which only the app, knowing every
// tool, can offer. The bench shows the Desk without them.

import { Refused } from '../../toolkit/Refused';
import { Desk, type DeskProps } from './Desk';

export function ToolDesk(props: Omit<DeskProps, 'Refusal'>) {
  return <Desk {...props} Refusal={Refused} />;
}
