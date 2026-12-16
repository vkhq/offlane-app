// What a toolkit's card asks before it removes a toolkit or installs a
// build under a licence.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ToolkitVariantOffer } from 'offlane-core/shared/toolkits';
import {
  licenceWords,
  removeToolkitWords,
} from '../../renderer/components/toolkitWords';

const standard: ToolkitVariantOffer = {
  id: 'standard',
  name: 'Standard',
  note: 'Word, Excel and PowerPoint files.',
  version: '1',
  size: 300 * 1024 * 1024,
  host: 'example.com',
  license: { name: 'A Licence', url: 'https://example.com/licence' },
  default: true,
};
const other: ToolkitVariantOffer = {
  ...standard,
  id: 'other',
  name: 'All Codecs',
  size: 80 * 1024 * 1024,
  host: 'downloads.example.org',
  default: false,
};

describe('removing a toolkit', () => {
  test('is asked first, naming it and the room it gives back', () => {
    const words = removeToolkitWords({
      name: 'Documents',
      installed: {
        variant: 'standard',
        version: '1',
        size: 450 * 1024 * 1024,
        source: 'user',
      },
    });
    assert.equal(words.title, 'Remove the Documents Toolkit?');
    assert.match(words.body, /^Removing it frees 450\.0 MB\. /);
    assert.equal(words.confirm, 'Remove');
    assert.equal(words.keep, 'Cancel');
  });

  test('says nothing of its size when that isn’t known', () => {
    const { body } = removeToolkitWords({
      name: 'Media',
      installed: { variant: 'lgpl', version: '1', size: null, source: 'user' },
    });
    assert.doesNotMatch(body, /frees|MB/);
    assert.match(body, /won’t work until it’s installed again/);
  });
});

describe('a build under a licence', () => {
  const said = ({ before, after }: { before: string; after: string }) =>
    `${before}LICENCE${after}`;

  test('the only build is said as the toolkit, not as a build', () => {
    const text = said(
      licenceWords({ name: 'Documents', offers: [standard] }, standard, true),
    );
    assert.match(text, /^The Documents toolkit isn’t part of this app/);
    assert.doesNotMatch(text, /Standard|build/);
    assert.match(text, /own licence: the LICENCE\./);
  });

  test('its size and source are said once', () => {
    // The card's line above says them already.
    const shown = said(
      licenceWords({ name: 'Documents', offers: [standard] }, standard, true),
    );
    assert.doesNotMatch(shown, /example\.com|MB/);
    // A build the line doesn't speak of says them itself.
    const unshown = said(
      licenceWords({ name: 'Media', offers: [standard, other] }, other, false),
    );
    assert.match(
      unshown,
      /It’s about 80\.0 MB, from downloads\.example\.org\./,
    );
  });

  test('one of several builds is named', () => {
    const text = said(
      licenceWords({ name: 'Media', offers: [standard, other] }, other, false),
    );
    assert.match(text, /^The All Codecs build of the Media toolkit/);
  });
});
