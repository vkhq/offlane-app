// SPDX-License-Identifier: GPL-3.0-or-later
// How wide an option's value may widen it in the options bar: an engine's
// name, such as Convert Document's "Document Converter", is shown whole
// rather than cut, as it is the one thing its option says.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { EngineOffer } from 'offlane-core/shared/engines';
import { options } from 'offlane-core/tools/documents/convert-document/options';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler and isn't here, and the
// core's state and the Mac's languages are heard from the preload: the bar
// needs none of them here.
const stub = (path: string, exports: object) => {
  const resolved = require.resolve(path);
  const module = new Module(resolved);
  module.filename = resolved;
  module.loaded = true;
  module.exports = exports;
  require.cache[resolved] = module;
};
stub('../../renderer/tools', { tools: [] });
stub('../../renderer/coreState', { useCoreAway: () => null });
const engines = require('../../renderer/toolkit/engines');
stub('../../renderer/toolkit/engines', {
  ...engines,
  useLanguageChoices: () => ({ setting: null, list: undefined, adds: null }),
});

const { OptionsBar, valueCap } =
  require('../../renderer/toolkit/OptionsBar') as typeof import('../../renderer/toolkit/OptionsBar');

const converter: EngineOffer = {
  id: 'pandoc',
  kind: 'download',
  area: 'document',
  name: 'Document Converter',
  ready: true,
  reason: null,
  download: null,
  onDisk: 17_294_326,
};

describe('an option’s value in the bar', () => {
  test('an engine’s name may run wider than another value', () => {
    assert.equal(valueCap('engine', false), 'max-w-36');
    assert.equal(valueCap('select', false), 'max-w-27');
    // A value with the editor's words after it keeps its own room.
    assert.equal(valueCap('select', true), 'max-w-44');
  });

  test('Convert Document’s Engine shows the converter’s whole name', () => {
    const markup = renderToStaticMarkup(
      createElement(OptionsBar, {
        options,
        values: { engine: 'pandoc', format: 'Markdown' },
        onChange: () => {},
        action: 'Convert',
        engineOffers: [converter],
      }),
    );
    // The copy that sets the option's width has the wider room.
    assert.match(
      markup,
      /<span aria-hidden="true" class="h-0 max-w-36 [^"]*">Document Converter<\/span>/,
    );
    // Format keeps the usual room.
    assert.match(
      markup,
      /<span aria-hidden="true" class="h-0 max-w-27 [^"]*">Markdown<\/span>/,
    );
  });
});
