import { useMemo } from 'react';

import { readyToolIds } from '../../shared/launcher/fileTools';
import { tools } from '../tools';
import { useConnectedIds } from './jobs';

/**
 * The ids of the tools that can run, as the launcher counts them (see
 * readyToolIds); null until the main process has said which have a back
 * end, so nothing is shown as coming soon before that is known.
 */
export function useReadyIds(): ReadonlySet<string> | null {
  const connected = useConnectedIds();
  return useMemo(
    () => (connected === null ? null : new Set(readyToolIds(tools, connected))),
    [connected],
  );
}
