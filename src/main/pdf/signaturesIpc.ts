// SPDX-License-Identifier: GPL-3.0-or-later
// Saved signatures, for the main window's page: each channel is one method
// (see the core's methods/signatures.ts), answered for its own page only,
// with an IpcResult. What the page sends is untrusted; the store checks it
// all. A new signature's picture is checked here too, before it is made into
// the text it goes to the core as.
import { FRAME_LIMITS, FrameKind } from 'offlane-core/shared/core/wire';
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

/**
 * The most bytes a picture can have and still fit, as base64, in the one
 * message the core takes it in: four letters for every three bytes, with
 * room left for the rest of the call. A larger one would never be answered.
 */
export const MAX_PICTURE_BYTES =
  Math.floor((FRAME_LIMITS[FrameKind.json] - 8 * 1024) / 4) * 3;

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
    const checked = checkNewSignature(sent);
    if (!checked.ok) throw new Error(checked.message);
    const { label, kind, png, keep } = checked.value;
    if (png.length > MAX_PICTURE_BYTES) {
      throw new Error('This picture is too large to keep.');
    }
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
