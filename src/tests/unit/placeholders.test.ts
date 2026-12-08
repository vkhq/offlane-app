// The placeholders a form's menu offers for a link or a snippet's text:
// each is one the core reads and fills, and the browser tab's address,
// title and domain each come out as that part of the tab.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { fill, templateProblem } from 'offlane-core/shared/launcher/template';
import {
  LINK_PLACEHOLDERS,
  TEXT_PLACEHOLDERS,
} from '../../shared/launcher/placeholders';

const TAB = {
  url: 'https://www.example.com/a?b=c',
  title: 'An Example Page',
  domain: 'example.com',
};

/** A context with a tab in front, or none. */
const context = (browserTab: typeof TAB | null) => ({
  now: Date.UTC(2026, 11, 8, 12),
  timeZone: 'UTC',
  locale: 'en-GB',
  uuid: () => 'an-id',
  browserTab,
});

/** A placeholder as the person would leave it: an argument named. */
const named = (value: string) => value.replace('name=""', 'name="what"');

describe('the placeholder menu', () => {
  test('offers only what the core can fill, each once', () => {
    for (const list of [LINK_PLACEHOLDERS, TEXT_PLACEHOLDERS]) {
      for (const { value, label } of list) {
        assert.equal(templateProblem(named(value)), null, value);
        assert.ok(label, value);
      }
      const values = list.map(({ value }) => value);
      assert.equal(new Set(values).size, values.length);
      const labels = list.map(({ label }) => label);
      assert.equal(new Set(labels).size, labels.length);
    }
  });

  test('a snippet’s own placeholders are not offered for a link', () => {
    const link = LINK_PLACEHOLDERS.map(({ value }) => value);
    assert.ok(!link.includes('{selection}'));
    assert.ok(!link.includes('{cursor}'));
    assert.ok(link.includes('{query}'));
  });

  test('the tab’s address, title and domain, in links and in text', () => {
    for (const list of [LINK_PLACEHOLDERS, TEXT_PLACEHOLDERS]) {
      const tab = list.filter(({ value }) => value.startsWith('{browser-tab'));
      assert.deepEqual(
        tab.map(({ label }) => label),
        ['Browser Tab Address', 'Browser Tab Title', 'Browser Tab Domain'],
      );
      assert.deepEqual(
        tab.map(
          ({ value }) => fill(value, context(TAB), { encode: 'none' }).text,
        ),
        [TAB.url, TAB.title, TAB.domain],
      );
    }
  });

  test('with no tab in front, each part is empty', () => {
    for (const { value } of TEXT_PLACEHOLDERS) {
      if (!value.startsWith('{browser-tab')) continue;
      assert.equal(fill(value, context(null), { encode: 'none' }).text, '');
    }
  });
});
