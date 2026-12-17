// SPDX-License-Identifier: GPL-3.0-or-later
// A tool whose only engine is downloaded (the document converter, which has
// no macOS engine to fall back to) while that engine isn't on this Mac: its
// button is held, and its card offers the download, rather than letting
// it start a run that can only fail.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type DownloadPart,
  type EngineOffer,
  resolveEngine,
} from 'offlane-core/shared/engines';
import {
  secondEngine,
  secondEngineLabel,
} from 'offlane-core/shared/engineDownloads';
import {
  notDownloadedReason,
  offerReason,
} from '../../renderer/toolkit/readiness';

describe('a tool whose only engine is still to be downloaded', () => {
  const part: DownloadPart = {
    id: 'pandoc',
    name: 'pandoc',
    role: 'program',
    version: '3.14',
    bytes: 17_294_326,
    licence: { name: 'GPL-3.0-or-later', url: 'https://example.com/licence' },
    madeBy: 'The pandoc project',
    sha256: 'a'.repeat(64),
  };
  const toDownload: EngineOffer = {
    id: 'pandoc',
    kind: 'download',
    area: 'document',
    name: 'Document Converter',
    ready: false,
    reason: null,
    download: { parts: [part], bytes: part.bytes },
    onDisk: null,
  };
  test('is held, with the download offered in its place', () => {
    const reason = offerReason(toDownload);
    assert.ok(reason);
    assert.equal(reason.words, 'Document Converter isn’t downloaded yet.');
    // Its card's one button downloads it, saying what it comes to; the
    // sheet it opens names its maker and licence before anything comes.
    const second = secondEngine([toDownload]);
    assert.equal(second, toDownload);
    assert.equal(
      secondEngineLabel(toDownload).shown,
      'Download Document Converter · 16 MB',
    );
    // The same reason each time, so the page doesn't see it change.
    assert.equal(offerReason(toDownload), reason);
  });

  test('runs once it is downloaded', () => {
    const ready: EngineOffer = {
      ...toDownload,
      ready: true,
      download: null,
      onDisk: part.bytes,
    };
    assert.equal(offerReason(ready), null);
  });

  test('says its own reason where it can’t be had', () => {
    const refused: EngineOffer = {
      ...toDownload,
      reason: { code: 'unavailable', words: 'Not on this Mac.', action: null },
      download: null,
    };
    assert.equal(offerReason(refused)?.words, 'Not on this Mac.');
    // Neither downloaded nor to be had, with no reason of its own: nothing
    // to offer, and nothing said in its place.
    assert.equal(offerReason({ ...toDownload, download: null }), null);
  });

  test('runs on it, chosen or not, as it is the only one', () => {
    assert.equal(resolveEngine([toDownload], ''), toDownload);
    assert.equal(resolveEngine([toDownload], 'pandoc'), toDownload);
  });

  test('a tool with a macOS engine still falls back to it, as before', () => {
    const mac: EngineOffer = {
      ...toDownload,
      id: 'macos',
      kind: 'macos',
      area: 'translation',
      name: 'macOS',
      ready: true,
      download: null,
    };
    const other = { ...toDownload, area: 'translation' as const };
    assert.equal(resolveEngine([mac, other], other.id), mac);
    // A macOS engine is never said to be still to download.
    assert.equal(notDownloadedReason({ ...mac, ready: false }), null);
  });
});
