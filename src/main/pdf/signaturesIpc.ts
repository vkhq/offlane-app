// SPDX-License-Identifier: GPL-3.0-or-later
// Saved signatures, for the main window's page: only it may ask, checked by
// its URL, and every request is answered with an IpcResult. What the page
// sends is untrusted; the store checks it all.
import { SIGNATURES_IPC } from '../../shared/pdf/signatures';
import { fromOrigin } from '../launcher/ipc';
import type { SignatureStore } from './signatures';

export function registerSignaturesIpc(deps: {
  appOrigin: string;
  store: SignatureStore;
}): void {
  const { handle } = fromOrigin(deps.appOrigin);
  const { store } = deps;
  handle(SIGNATURES_IPC.list, () => store.list());
  handle(SIGNATURES_IPC.picture, (id: unknown) => store.picture(id));
  handle(SIGNATURES_IPC.add, (signature: unknown) => store.add(signature));
  handle(SIGNATURES_IPC.remove, (id: unknown) => store.remove(id));
}
