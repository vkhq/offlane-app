// Money in the launcher's calculator: answered by the day's rates that main
// hands the page, as the core answers it for the other launcher, drawn as a
// card, and not answered at all while there are no rates to answer with.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { numberStyle } from 'offlane-core/shared/launcher/calc/numbers';
import type { Rates } from 'offlane-core/shared/launcher/calc/rates';
import {
  answerItem,
  moneyAnswer,
} from '../../../renderer/launcher/providers/calculator';

const RATES: Rates = {
  date: '2026-12-10',
  perEuro: { USD: 1.25, INR: 100, GBP: 0.8 },
};

const US = numberStyle('point', 'en-US');

describe('money in the calculator', () => {
  test('converts an amount to the other currency the Region would want', () => {
    const answer = moneyAnswer('100 usd', RATES, 'en-US', US);
    assert.ok(answer);
    assert.equal(answer.result, '80.00 EUR');
    assert.equal(answer.copy, '80.00 EUR');
    assert.match(answer.expression, /^100 USD to EUR at the rate of /);
    // In Britain, the pound.
    const british = moneyAnswer(
      '100 usd',
      RATES,
      'en-GB',
      numberStyle('point', 'en-GB'),
    );
    assert.equal(british?.result, '64.00 GBP');
  });

  test('converts to the currency asked for', () => {
    assert.equal(
      moneyAnswer('100 usd to eur', RATES, 'en-US', US)?.result,
      '80.00 EUR',
    );
    const rupees = moneyAnswer('$100 in inr', RATES, 'en-US', US);
    assert.equal(rupees?.result, '8,000.00 INR');
    assert.equal(rupees?.copy, '8000.00 INR');
  });

  test('reads the numbers as the Region writes them until main says how', () => {
    const answer = moneyAnswer('1.000 usd to eur', RATES, 'de-DE', undefined);
    assert.equal(answer?.copy, '800,00 EUR');
  });

  test('is drawn as a card naming both currencies', () => {
    const answer = moneyAnswer('100 usd to eur', RATES, 'en-US', US);
    assert.ok(answer);
    const card = answerItem(answer, US).calc?.card;
    assert.ok(card);
    assert.equal(card.leftName, 'US Dollars');
    assert.equal(card.rightName, 'Euros');
  });

  test('answers nothing without rates', () => {
    for (const typed of ['100 usd', '100 usd to eur', '$100 in inr']) {
      assert.equal(moneyAnswer(typed, null, 'en-US', US), null);
      assert.equal(moneyAnswer(typed, undefined, 'en-US', US), null);
    }
  });

  test('answers nothing by rates that aren’t rates', () => {
    const broken = [
      { date: 'yesterday', perEuro: { USD: 1.25 } },
      { date: '2026-12-10', perEuro: { USD: -1 } },
      { date: '2026-12-10' },
      'rates',
    ] as unknown as Rates[];
    for (const rates of broken) {
      assert.equal(moneyAnswer('100 usd to eur', rates, 'en-US', US), null);
    }
  });

  test('answers nothing for a currency it has no rate for', () => {
    assert.equal(moneyAnswer('100 usd to jpy', RATES, 'en-US', US), null);
  });

  test('leaves what isn’t money to the rest of the calculator', () => {
    for (const typed of ['2+2', '6ft', '5m', '#ff0000', 'usd']) {
      assert.equal(moneyAnswer(typed, RATES, 'en-US', US), null, typed);
    }
  });
});
