// SPDX-License-Identifier: GPL-3.0-or-later
// Saved signatures, for the main window's page: each channel is one method
// (see the core's methods/signatures.ts), answered for its own page only,
// with an IpcResult. What the page sends is untrusted; the store checks it
// all. A new signature's picture is checked here too, before it is made into
// the text it goes to the core as.
import {
  checkNewSignature,
  SIGNATURES_IPC,
} from 'offlane-core/shared/pdf/signatures';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  type screenHandlers,
} from '../ipc/adapter';
import {
  MOST_PICTURE_BYTES,
  PICTURE_TOO_LARGE,
} from '../../shared/pdf/signatureSize';

export function registerSignaturesIpc(deps: {
  ipcHandle: ReturnType<typeof ipcAdapter>;
  handleFrom: ReturnType<typeof screenHandlers>['handleFrom'];
  registry: MethodTable;
}): void {
  const { ipcHandle, handleFrom, registry } = deps;
  ipcHandle(SIGNATURES_IPC.list, 'signatures.list');
  ipcHandle(SIGNATURES_IPC.picture, 'signatures.picture', (id) => ({ id }));
  handleFrom(SIGNATURES_IPC.add, (page, sent: unknown) => {
    // Bytes, no more of them than a signature may be, and a PNG: anything
    // else is refused with a sentence for the person, and never sent on.
    // The core also takes a picture as base64 text, as its other clients send
    // it; the page only ever has bytes, so text from it is refused too.
    const checked = checkNewSignature(
      typeof (sent as { png?: unknown } | null | undefined)?.png === 'string'
        ? null
        : sent,
    );
    if (!checked.ok) throw new Error(checked.message);
    const { label, kind, png, keep } = checked.value;
    // The page makes its pictures fit (see fitPicture), so this is one it
    // didn't make.
    if (png.length > MOST_PICTURE_BYTES) throw new Error(PICTURE_TOO_LARGE);
    // The core is sent JSON, which can't carry bytes: they go as base64.
    return callForPage(registry, page, 'signatures.add', {
      signature: {
        label,
        kind,
        png: Buffer.from(png).toString('base64'),
        keep,
      },
    });
  });
  ipcHandle(SIGNATURES_IPC.remove, 'signatures.remove', (id) => ({ id }));
}
