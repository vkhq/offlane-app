// SPDX-License-Identifier: GPL-3.0-or-later
// Saved signatures, for the main window's page: each channel is one method
// (see methods/signatures.ts), answered through the app's channel adapter
// for its own page only, with an IpcResult. What the page sends is
// untrusted; the store checks it all.
import { SIGNATURES_IPC } from '../../shared/pdf/signatures';
import type { Registry } from '../api/registry';
import type { ipcAdapter } from '../ipc/adapter';
import {
  addSignatureMethods,
  type SignatureMethodsDeps,
} from '../methods/signatures';

export function registerSignaturesIpc(
  deps: SignatureMethodsDeps & {
    registry: Registry;
    ipcHandle: ReturnType<typeof ipcAdapter>;
  },
): void {
  const { ipcHandle } = deps;
  addSignatureMethods(deps.registry, deps);
  ipcHandle(SIGNATURES_IPC.list, 'signatures.list');
  ipcHandle(SIGNATURES_IPC.picture, 'signatures.picture', (id) => ({ id }));
  ipcHandle(SIGNATURES_IPC.add, 'signatures.add', (signature) => ({
    signature,
  }));
  ipcHandle(SIGNATURES_IPC.remove, 'signatures.remove', (id) => ({ id }));
}
