// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';

import type { Microphone } from 'offlane-core/shared/recordings/library';
import { microphonesOf } from '../../shared/recordings';

/**
 * The microphones plugged in, by name, kept up as they come and go. Their
 * names are told to a page only once it has been let use the microphone,
 * so the list is read again whenever `again` changes: after a take starts.
 */
export function useMicrophones(again: unknown): Microphone[] {
  const [found, setFound] = useState<Microphone[]>([]);

  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices) return;
    let live = true;
    const list = () =>
      void devices.enumerateDevices().then(
        (all) => live && setFound(microphonesOf(all)),
        () => {},
      );
    list();
    devices.addEventListener('devicechange', list);
    return () => {
      live = false;
      devices.removeEventListener('devicechange', list);
    };
  }, [again]);

  return found;
}
