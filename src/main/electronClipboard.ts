import { clipboard } from 'electron';

import type { FileClipboard } from './clipboardFiles';
import { launcherNative } from './launcher/native';

/** The clipboard, as files are copied to it. */
export const electronFiles: FileClipboard = {
  writeItems: (items) => launcherNative()?.writeItems(items) ?? null,
  writeText: (text) => clipboard.writeText(text),
};
