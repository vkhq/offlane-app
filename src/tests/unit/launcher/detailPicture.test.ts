// How the side pane draws a row's picture: a QR code whole, square and
// sharp, named for VoiceOver; a copied picture or colour as a sample; and
// the pane drawn to markup for the rows the core makes.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { qrView } from 'offlane-core/shared/launcher/qrCode';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { detailPictureOf } from '../../../shared/launcher/detailPicture';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the pane needs no tool: it is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { DetailPane } =
  require('../../../renderer/launcher/views/ListView') as typeof import('../../../renderer/launcher/views/ListView');

/** A tiny PNG's data, as the helper gives a code's picture. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==';

/** The one row of the view a code is shown in, as the core makes it. */
const qrRow = (subject: Parameters<typeof qrView>[0]): LauncherItem => {
  const [section] = qrView(subject, PNG).sections;
  return section.items[0];
};

describe('the picture a row has in the side pane', () => {
  test('a QR code is drawn as a code, named by what it holds', () => {
    const row = qrRow({ kind: 'text', text: 'https://example.com/page' });
    assert.deepEqual(detailPictureOf(row), {
      kind: 'code',
      image: `data:image/png;base64,${PNG}`,
      label: 'QR Code: https://example.com/page',
    });
  });

  test('a network’s code is named by the network, never its password', () => {
    const row = qrRow({
      kind: 'wifi',
      network: 'Home',
      text: 'WIFI:T:WPA;S:Home;P:secret-words;;',
    });
    const picture = detailPictureOf(row);
    assert.equal(picture?.kind, 'code');
    assert.equal(
      picture?.kind === 'code' && picture.label,
      'QR Code: Wi-Fi: Home',
    );
    assert.ok(!JSON.stringify(picture).includes('secret-words'));
  });

  test('a code whose picture isn’t PNG data is only a sample', () => {
    const row = qrRow({ kind: 'text', text: 'Hello' });
    const other = {
      ...row,
      detail: { ...row.detail!, image: 'https://example.com/code.png' },
    };
    assert.deepEqual(detailPictureOf(other), { kind: 'sample' });
  });

  test('a copied picture or colour is a sample, and a row without either has none', () => {
    const clip = {
      source: 'clip',
      title: 'Picture',
      detail: { image: `data:image/png;base64,${PNG}`, metadata: [] },
    } satisfies Pick<LauncherItem, 'source' | 'title' | 'detail'>;
    assert.deepEqual(detailPictureOf(clip), { kind: 'sample' });
    assert.deepEqual(
      detailPictureOf({
        source: 'clip',
        title: '#FF0000',
        detail: { colour: '#FF0000', metadata: [] },
      }),
      { kind: 'sample' },
    );
    assert.equal(
      detailPictureOf({
        source: 'qr-code',
        title: 'Hello',
        detail: { text: 'Hello', metadata: [] },
      }),
      null,
    );
    assert.equal(detailPictureOf({ source: 'clip', title: 'Text' }), null);
  });
});

describe('the side pane, drawn', () => {
  const drawn = (item: LauncherItem) =>
    renderToStaticMarkup(createElement(DetailPane, { item }));

  test('draws a QR code whole, square and sharp, said to VoiceOver', () => {
    const html = drawn(qrRow({ kind: 'text', text: 'Hello there' }));
    const img = /<img([^>]*)>/.exec(html)?.[1] ?? '';
    assert.match(img, /alt="QR Code: Hello there"/);
    assert.match(img, /src="data:image\/png;base64,/);
    for (const name of [
      'aspect-square',
      'w-full',
      'object-contain',
      'crisp-pixels',
    ]) {
      assert.ok(img.includes(name), name);
    }
    // Cut to fit, a code would lose the corners a camera finds it by.
    assert.ok(!img.includes('object-cover'));
    assert.ok(!img.includes('max-h-'));
    // Its text and facts are still beside it.
    assert.ok(html.includes('Hello there</p>'));
    assert.ok(html.includes('Length'));
  });

  test('draws a copied picture as a sample, as before', () => {
    const html = drawn({
      id: 'clip:1',
      source: 'clip',
      title: 'Picture',
      actions: [],
      detail: { image: `data:image/png;base64,${PNG}`, metadata: [] },
    });
    const img = /<img([^>]*)>/.exec(html)?.[1] ?? '';
    assert.match(img, /alt=""/);
    assert.ok(img.includes('max-h-44'));
    assert.ok(!img.includes('crisp-pixels'));
  });
});
