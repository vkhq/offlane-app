// A calculation drawn as a card: which answers have one, what is checked
// before it is drawn, what VoiceOver is told about it, and how it is drawn
// beside rows that stay rows. The list is drawn to markup, as the page
// would draw it before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { readColour } from 'offlane-core/shared/launcher/calc/colour';
import { currencyAnswer } from 'offlane-core/shared/launcher/calc/currency';
import type { CalcSpan } from 'offlane-core/shared/launcher/calc/highlight';
import { numberStyle } from 'offlane-core/shared/launcher/calc/numbers';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { calculate } from '../../../shared/launcher/calc';
import {
  CARD_TEXT_FITS,
  cardLabel,
  cardOf,
  cardTextSize,
} from '../../../shared/launcher/calcSpans';
import { answerItem } from '../../../renderer/launcher/providers/calculator';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the list is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');

const numbers = numberStyle('point', 'en-US');

/** The answer's row for what is typed, as the page builds it. */
function rowOf(typed: string): LauncherItem {
  const answer =
    readColour(typed) ?? calculate(typed, 'en-US', undefined, numbers);
  assert.ok(answer, `${typed} has an answer`);
  return answerItem(answer, numbers);
}

/** A money answer's row, by rates of a day. */
function moneyRow(typed: string): LauncherItem {
  const answer = currencyAnswer(
    typed,
    { date: '2026-12-10', perEuro: { USD: 1.05 } },
    numbers,
  );
  assert.ok(answer, `${typed} has an answer`);
  return answerItem(answer, numbers);
}

const LONG_SUM = '12345678*98765432+123456789-987654321/3';

/** Each part of a half, as "kind:text", spaces left out. */
const parts = (spans: readonly CalcSpan[]) =>
  spans
    .filter(({ text }) => text.trim() !== '')
    .map(({ kind, text }) => `${kind}:${text}`);

describe('a calculation’s card', () => {
  test('is a conversion from what is worked out to its answer', () => {
    const card = cardOf(rowOf('6ft'));
    assert.ok(card);
    assert.deepEqual(parts(card.left), [
      'number:6',
      'unit:ft',
      'connector:to',
      'unit:meter',
    ]);
    assert.deepEqual(parts(card.right), ['number:1.8288', 'unit:m']);
    assert.equal(card.leftName, 'Feet');
    assert.equal(card.rightName, 'Meters');
  });

  test('says what a conversion asked for is in', () => {
    const card = cardOf(rowOf('6ft to cm'));
    assert.ok(card);
    assert.deepEqual(parts(card.left), [
      'number:6',
      'unit:ft',
      'connector:→',
      'unit:cm',
    ]);
    assert.equal(card.leftName, 'Feet');
    assert.equal(card.rightName, 'Centimeters');
  });

  test('has no names for a plain sum', () => {
    const card = cardOf(rowOf('2+2'));
    assert.ok(card);
    assert.deepEqual(parts(card.left), ['number:2', 'operator:+', 'number:2']);
    assert.deepEqual(parts(card.right), ['number:4']);
    assert.equal(card.leftName, undefined);
    assert.equal(card.rightName, undefined);
  });

  test('names money by its currencies, without the rates’ day', () => {
    const row = moneyRow('100 usd to eur');
    const card = cardOf(row);
    assert.ok(card);
    // The row still says which day's rates, under the card's answer.
    assert.match(row.subtitle ?? '', /at the rate of/);
    assert.equal(card.left.map(({ text }) => text).join(''), '100 USD to EUR');
    assert.equal(card.leftName, 'US Dollars');
    assert.equal(card.rightName, 'Euros');
  });

  test('is none for a colour, which keeps its row and swatch', () => {
    const row = rowOf('#ff0000');
    assert.equal(cardOf(row), null);
    assert.ok(row.calc?.swatch);
  });

  test('is refused where its answer isn’t the row’s', () => {
    const row = rowOf('6ft');
    const card = row.calc?.card;
    assert.ok(card);
    const wrong = (change: object) =>
      cardOf({ ...row, calc: { ...row.calc!, card: { ...card, ...change } } });
    assert.equal(wrong({ right: [{ text: '2 m', kind: 'number' }] }), null);
    assert.equal(wrong({ left: [{ text: '7 ft', kind: 'number' }] }), null);
    // Only the start of what was worked out, cut in a word.
    assert.equal(wrong({ left: [{ text: '6 f', kind: 'number' }] }), null);
    assert.equal(wrong({ left: [] }), null);
    assert.equal(
      wrong({ right: [{ text: '1.8288 m', kind: 'script' }] }),
      null,
    );
    assert.equal(wrong({ right: '1.8288 m' }), null);
    assert.equal(
      wrong({
        right: Array.from({ length: 401 }, () => ({ text: '', kind: 'text' })),
      }),
      null,
    );
    assert.equal(
      cardOf({ ...row, calc: { ...row.calc!, card: 'x' as never } }),
      null,
    );
  });

  test('leaves out a name that is no plain name', () => {
    const row = rowOf('6ft');
    const card = row.calc?.card;
    assert.ok(card);
    for (const name of ['', '   ', 'F'.repeat(49), 'Feet\nCopy', '<b>', 42]) {
      const checked = cardOf({
        ...row,
        calc: { ...row.calc!, card: { ...card, leftName: name as string } },
      });
      assert.ok(checked);
      assert.equal(checked.leftName, undefined, String(name));
      assert.equal(checked.rightName, 'Meters');
    }
    const money = cardOf(moneyRow('5 usd to eur'));
    assert.equal(money?.leftName, 'US Dollars');
  });
});

describe('what VoiceOver is told about a card', () => {
  test('reads each amount with its unit in full', () => {
    assert.equal(
      cardLabel(cardOf(rowOf('6ft'))!),
      '6 Feet to meter equals 1.8288 Meters',
    );
    assert.equal(
      cardLabel(cardOf(rowOf('6ft to cm'))!),
      '6 Feet → cm equals 182.88 Centimeters',
    );
  });

  test('reads a sum as it is written', () => {
    assert.equal(cardLabel(cardOf(rowOf('2+2'))!), '2 + 2 equals 4');
  });

  test('reads money by its currencies’ names', () => {
    const label = cardLabel(cardOf(moneyRow('100 usd to eur'))!);
    assert.match(label, /^100 US Dollars to EUR equals [\d.]+ Euros$/);
  });
});

describe('a half of a card’s text', () => {
  const text = (length: number): CalcSpan[] => [
    { text: '9'.repeat(length), kind: 'number' },
  ];

  test('is as large as it fits, then smaller, down to the least', () => {
    assert.equal(cardTextSize(text(1)), 'large');
    assert.equal(cardTextSize(text(CARD_TEXT_FITS.large)), 'large');
    assert.equal(cardTextSize(text(CARD_TEXT_FITS.large + 1)), 'middle');
    assert.equal(cardTextSize(text(CARD_TEXT_FITS.middle)), 'middle');
    assert.equal(cardTextSize(text(CARD_TEXT_FITS.middle + 1)), 'least');
    assert.equal(cardTextSize(text(500)), 'least');
  });
});

/** Every opening tag in some markup, with its attributes. */
function tagsOf(html: string) {
  return [...html.matchAll(/<([a-z]+)((?:\s[^>]*?)?)\/?>/g)].map(
    ([, name, rest]) => ({
      name,
      props: Object.fromEntries(
        [...rest.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)].map(
          ([, key, value]) => [key, value ?? ''],
        ),
      ),
    }),
  );
}

/** A list of one row, drawn, selected or not. */
const draw = (item: LauncherItem, selected = 0) =>
  renderToStaticMarkup(
    createElement(ResultList, {
      sections: [{ heading: 'Calculator', items: [item] }],
      selected,
      onSelect: () => {},
      onRun: () => {},
    }),
  );

/** The one row's tag, and everything inside it. */
function drawn(item: LauncherItem, selected = 0) {
  const html = draw(item, selected);
  const tags = tagsOf(html);
  const row = tags.find(({ props }) => props.role === 'option');
  assert.ok(row);
  // The row is named by its section's heading, as it is the section's first
  // row, and then by its own name, never by the button inside it, which
  // says what a press does.
  const [heading, own] = row.props['aria-labelledby'].split(' ');
  assert.equal(heading, 'launcher-results-heading-0');
  const namer = tags.find(({ props }) => props.id === own);
  assert.ok(namer);
  // A spoken name of its own is kept in an element never read on its own;
  // a row with none is named by what it shows.
  const name =
    namer.props.hidden === ''
      ? new RegExp(`<span id="${own}" hidden="">([^<]*)</span>`).exec(html)?.[1]
      : undefined;
  return { html, tags, row, name };
}

describe('the card in the list', () => {
  test('is the whole row, one option read by its label', () => {
    const { row, html, name } = drawn(rowOf('6ft'));
    assert.equal(row.props.id, 'launcher-result-0');
    assert.equal(row.props['aria-selected'], 'true');
    assert.equal(name, '6 Feet to meter equals 1.8288 Meters');
    // What ↵ does with it; the heading is in its name.
    assert.equal(row.props['aria-description'], 'Copy Answer');
    assert.match(row.props.class, /\bh-launcher-calc-card\b/);
    assert.match(row.props.class, /\brounded-launcher-card-css squircle\b/);
    // Selected, it has the selected row's fill.
    assert.match(row.props.class, /\bbg-launcher-active\b/);
    // No tile and no kind: the card is the row.
    assert.doesNotMatch(html, /Calculation/);
    assert.doesNotMatch(html, /size-launcher-tile/);
  });

  test('has a faint fill when it isn’t selected', () => {
    const { row } = drawn(rowOf('6ft'), 1);
    assert.equal(row.props['aria-selected'], 'false');
    assert.match(row.props.class, /\bbg-launcher-field\b/);
    assert.doesNotMatch(row.props.class, /\bbg-launcher-active\b/);
  });

  test('draws both halves in the ink colour, only the joining word dimmed', () => {
    const { html } = drawn(rowOf('6ft'));
    assert.match(html, /<span class="text-launcher-soft">to<\/span>/);
    // Units are no colour of their own in a card: the line's ink.
    assert.doesNotMatch(html, /text-launcher-calc-unit/);
    const halves = [
      ...html.matchAll(
        /<span title="([^"]*)" class="[^"]*\btext-launcher-ink\b[^"]*">((?:[^<]|<span class="[^"]*">[^<]*<\/span>)*)<\/span>/g,
      ),
    ];
    assert.deepEqual(
      halves.map(([, title]) => title),
      ['6 ft to meter', '1.8288 m'],
    );
    assert.match(
      halves[0][2],
      /^6 ft <span class="text-launcher-soft">to<\/span> meter$/,
    );
    assert.equal(halves[1][2], '1.8288 m');
    assert.match(html, /title="6 ft to meter"/);
    assert.match(html, /title="1.8288 m"/);
    assert.match(html, />→<\/span>/);
    assert.match(html, /size-launcher-calc-arrow/);
    // The names, on pills under their halves.
    const pills = [
      ...html.matchAll(/h-launcher-calc-name[^>]*><span[^>]*>([^<]*)</g),
    ];
    assert.deepEqual(
      pills.map(([, name]) => name),
      ['Feet', 'Meters'],
    );
    assert.equal(
      (html.match(/text-launcher-calc-card(?![-\w])/g) ?? []).length,
      2,
    );
  });

  test('has no pills for a plain sum', () => {
    const { html, name } = drawn(rowOf('2+2'));
    assert.equal(name, '2 + 2 equals 4');
    assert.doesNotMatch(html, /h-launcher-calc-name/);
    // Operators keep their colour in a card.
    assert.match(html, /<span class="text-launcher-calc-operator">\+<\/span>/);
  });

  test('leaves a row’s units coloured', () => {
    const item = rowOf('6ft');
    assert.ok(item.calc?.card);
    const { calc } = item;
    const { html } = drawn({ ...item, calc: { ...calc, card: undefined } });
    assert.doesNotMatch(html, /h-launcher-calc-card/);
    assert.match(html, /<span class="text-launcher-calc-unit">ft<\/span>/);
    assert.match(html, /<span class="text-launcher-calc-unit">m<\/span>/);
  });

  test('keeps money’s rates’ day out of the card', () => {
    const { html } = drawn(moneyRow('100 usd to eur'));
    assert.doesNotMatch(html, /at the rate of/);
    assert.match(html, />US Dollars</);
    assert.match(html, />Euros</);
  });

  test('draws a long sum smaller, the whole of it in its tooltip', () => {
    const row = rowOf(LONG_SUM);
    const { html } = drawn(row);
    assert.match(html, /text-launcher-calc-card-least/);
    assert.match(
      html,
      new RegExp(`title="${row.subtitle!.replace(/[+*]/g, '\\$&')}"`),
    );
    assert.match(html, /max-w-full truncate/);
  });

  test('leaves a colour as its row, with its swatch', () => {
    const { html, row, name } = drawn(rowOf('#ff0000'));
    assert.equal(name, undefined);
    // No card, so nothing to copy is said.
    assert.equal(row.props['aria-description'], undefined);
    assert.match(row.props.class, /\bh-launcher-answer\b/);
    assert.doesNotMatch(html, /h-launcher-calc-card/);
    assert.match(html, /<rect[^>]*fill="#ff0000"/);
  });

  test('leaves a time as its row', () => {
    const { html } = drawn(rowOf('10:30 + 2h'));
    assert.doesNotMatch(html, /h-launcher-calc-card/);
    assert.match(html, /Calculation/);
  });
});
