// SPDX-License-Identifier: GPL-3.0-or-later
// Saved signatures, for the main window's page: each channel is one method
// (see methods/signatures.ts, which the core registers), answered through
// the app's channel adapter for its own page only, with an IpcResult. What
// the page sends is untrusted; the store checks it all.
import { SIGNATURES_IPC } from 'offlane-core/shared/pdf/signatures';
import type { ipcAdapter } from '../ipc/adapter';

export function registerSignaturesIpc(deps: {
  ipcHandle: ReturnType<typeof ipcAdapter>;
}): void {
  const { ipcHandle } = deps;
  ipcHandle(SIGNATURES_IPC.list, 'signatures.list');
  ipcHandle(SIGNATURES_IPC.picture, 'signatures.picture', (id) => ({ id }));
  ipcHandle(SIGNATURES_IPC.add, 'signatures.add', (signature) => ({
    signature,
  }));
  ipcHandle(SIGNATURES_IPC.remove, 'signatures.remove', (id) => ({ id }));
}
