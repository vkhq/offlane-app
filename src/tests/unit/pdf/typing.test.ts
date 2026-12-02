// Text and dates typed onto pages: the sizes offered and kept, how tall a
// text's box is, dates as a Mac in several regions writes them, a change
// to a text as a step that can be undone, and what a tab, a job's check and
// main's locale call take from a hostile page.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { type PdfPage, registerPdfIpc } from '../../../main/pdf/ipc';
import type { PdfDocs } from '../../../main/pdf/docs';
import { PdfSecrets } from '../../../main/pdf/secrets';
import { textFill } from '../../../main/pdf/worker/place';
import { checkJob } from '../../../shared/pdf/jobs';
import {
  type Sizes,
  type Thing,
  TEXT_SIZES,
  historyOf,
  placed,
  readThings,
  run,
  undo,
  undoTitle,
} from '../../../shared/pdf/place';
import { PDF_IPC } from '../../../shared/pdf/types';
import {
  DATE_STYLES,
  DEFAULT_CHOICE,
  EMPTY_WIDTH,
  LINE_HEIGHT,
  TEXT_SIZES_OFFERED,
  dayOf,
  formatDay,
  isBlank,
  isDay,
  linesOf,
  offeredSize,
  readChoice,
  readDateMark,
  textHeight,
  textWidth,
  usableLocale,
  writable,
} from '../../../shared/pdf/typing';

const sizes: Sizes = [
  [595, 842],
  [200, 100],
];

const text = (over: Partial<Thing> = {}): Thing =>
  ({
    id: 'x',
    kind: 'text',
    text: 'Paid',
    size: 12,
    page: 0,
    box: [100, 100, 30, 14.4],
    ...over,
  }) as Thing;

describe('sizes and boxes', () => {
  test('sizes offered run from 8 to 36 points, and any other is the nearest', () => {
    assert.equal(TEXT_SIZES_OFFERED[0], 8);
    assert.equal(TEXT_SIZES_OFFERED.at(-1), 36);
    assert.equal(offeredSize(13), 12);
    assert.equal(offeredSize(2), 8);
    assert.equal(offeredSize(300), 36);
    assert.equal(offeredSize(Number.NaN), DEFAULT_CHOICE.size);
  });

  test('a choice kept with a tab is read back, or is the default', () => {
    assert.deepEqual(readChoice({ size: 24, colour: 'blue' }), {
      size: 24,
      colour: 'blue',
    });
    assert.deepEqual(readChoice({ size: 23, colour: 'red' }), {
      size: 24,
      colour: 'black',
    });
    for (const raw of [null, 'blue', 7, [], { size: '12' }])
      assert.deepEqual(readChoice(raw), DEFAULT_CHOICE);
  });

  test('a box is a line high for each line, and wide enough to type in', () => {
    assert.deepEqual(linesOf('a\nb\r\nc'), ['a', 'b', 'c']);
    assert.equal(textHeight('one', 10), LINE_HEIGHT * 10);
    assert.equal(textHeight('one\ntwo\n', 10), 3 * LINE_HEIGHT * 10);
    assert.equal(textWidth(0, '', 10), EMPTY_WIDTH * 10);
    assert.equal(textWidth(5, ' ', 10), EMPTY_WIDTH * 10);
    assert.ok(textWidth(100, 'Wide words', 10) > 100);
    assert.ok(textWidth(Number.NaN, 'x', 10) > 0);
    assert.equal(isBlank(' \n\t'), true);
    assert.equal(isBlank(' a '), false);
  });
});

describe('dates', () => {
  test('a day is a real one, written year-month-day', () => {
    for (const good of ['2026-12-02', '2024-02-29', '0001-01-01', '9999-12-31'])
      assert.equal(isDay(good), true, good);
    for (const bad of [
      '2026-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-1-1',
      '0000-01-01',
      ' 2026-12-02',
      20261202,
      null,
    ])
      assert.equal(isDay(bad), false, String(bad));
  });

  test('today is the day where the Mac is, not in Greenwich', () => {
    assert.equal(dayOf(new Date(2026, 11, 2, 23, 59)), '2026-12-02');
    assert.equal(dayOf(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
  });

  test('written as the Mac writes it, by its region', () => {
    const day = '2026-12-02';
    assert.equal(formatDay(day, 'short', 'en-GB'), '02/12/2026');
    assert.equal(formatDay(day, 'short', 'en-US'), '12/2/26');
    assert.equal(formatDay(day, 'medium', 'en-GB'), '2 Dec 2026');
    assert.equal(formatDay(day, 'long', 'en-US'), 'December 2, 2026');
    assert.equal(formatDay(day, 'long', 'de-DE'), '2. Dezember 2026');
    assert.equal(formatDay(day, 'long', 'ru-RU'), '2 декабря 2026 г.');
    assert.equal(formatDay(day, 'iso', 'en-US'), day);
    // The day doesn't move with the Mac's time zone.
    assert.equal(formatDay('2026-01-01', 'short', 'en-GB'), '01/01/2026');
  });

  test('only ever in letters it can be saved in', () => {
    const day = '2026-12-02';
    // A region whose dates use letters Noto Sans hasn't: Western digits
    // if that is enough, else year-month-day.
    for (const locale of ['ar-EG', 'ja-JP', 'zh-CN', 'th-TH', 'fa-IR']) {
      for (const style of DATE_STYLES) {
        const written = formatDay(day, style, locale);
        assert.ok(writable(written), `${locale} ${style}: ${written}`);
        assert.doesNotMatch(written, /[‎‏؜]/u);
      }
    }
    assert.equal(formatDay(day, 'long', 'ja-JP'), day);
    assert.equal(writable('Zoë Ελλάδα Кириллица Tiếng Việt – 2'), true);
    assert.equal(writable('二〇二六'), false);
  });

  test('a day that isn’t one, or a locale that isn’t, still writes something', () => {
    assert.equal(formatDay('nonsense', 'long', 'en-GB'), 'nonsense');
    assert.ok(writable(formatDay('2026-12-02', 'long', 'xx-not-real')));
  });

  test('a date kept with a tab is read back only when whole', () => {
    assert.deepEqual(readDateMark({ day: '2026-12-02', style: 'long' }), {
      day: '2026-12-02',
      style: 'long',
    });
    assert.equal(readDateMark({ day: '2026-12-32', style: 'long' }), null);
    assert.equal(readDateMark({ day: '2026-12-02', style: 'fancy' }), null);
    assert.equal(readDateMark('2026-12-02'), null);
  });

  test('a locale from main is used only if it is a plain, known one', () => {
    assert.equal(usableLocale('en-GB'), 'en-GB');
    assert.equal(usableLocale('en_GB'), 'en-GB');
    for (const bad of ['', 'en GB', '<b>', 'x'.repeat(65), 7, null])
      assert.equal(usableLocale(bad), null, String(bad));
  });
});

describe('changing a text', () => {
  test('typing keeps its top left; its box grows to the width measured', () => {
    const [after] = run(
      historyOf([text()]),
      { do: 'write', id: 'x', text: 'Paid in full', width: 70 },
      sizes,
    ).now;
    assert.equal(after.kind === 'text' && after.text, 'Paid in full');
    assert.deepEqual(after.box.slice(0, 3), [100, 100, 70]);
    assert.ok(Math.abs(after.box[3] - LINE_HEIGHT * 12) < 1e-9);
  });

  test('a new size makes it taller by its lines; a colour is kept', () => {
    const [after] = run(
      historyOf([text({ text: 'One\nTwo' } as Partial<Thing>)]),
      { do: 'write', id: 'x', size: 20, colour: 'blue', width: 50 },
      sizes,
    ).now;
    assert.ok(after.kind === 'text');
    assert.equal(after.size, 20);
    assert.equal(after.colour, 'blue');
    assert.ok(Math.abs(after.box[3] - 2 * LINE_HEIGHT * 20) < 1e-9);
    // Black is no colour at all.
    const [black] = run(
      historyOf([after]),
      { do: 'write', id: 'x', colour: 'black', width: 50 },
      sizes,
    ).now;
    assert.ok(black.kind === 'text' && !('colour' in black));
  });

  test('too wide for its page, it comes onto it smaller', () => {
    const [after] = run(
      historyOf([text({ page: 1, box: [0, 0, 30, 14.4] })]),
      { do: 'write', id: 'x', text: 'A very long line', width: 400 },
      sizes,
    ).now;
    assert.ok(after.kind === 'text');
    assert.ok(after.box[0] >= 0 && after.box[0] + after.box[2] <= 200 + 1e-9);
    assert.ok(Math.abs(after.size - 6) < 1e-9, String(after.size));
    assert.ok(Math.abs(after.box[3] - LINE_HEIGHT * after.size) < 1e-9);
  });

  test('a run of typing is one step to undo, named for what changed', () => {
    let history = historyOf([text({ text: '' } as Partial<Thing>)]);
    for (const [i, typed] of ['P', 'Pa', 'Pai', 'Paid'].entries())
      history = run(
        history,
        { do: 'write', id: 'x', text: typed, width: 30 },
        sizes,
        i > 0,
      );
    assert.equal(history.past.length, 1);
    assert.equal(undoTitle(history), 'Undo Change Text');
    const undone = undo(history).now[0];
    assert.equal(undone.kind === 'text' && undone.text, '');
    const sized = run(
      history,
      { do: 'write', id: 'x', size: 9, width: 20 },
      sizes,
    );
    assert.equal(undoTitle(sized), 'Undo Change Text Size');
    const blue = run(
      history,
      { do: 'write', id: 'x', colour: 'blue', width: 30 },
      sizes,
    );
    assert.equal(undoTitle(blue), 'Undo Change Text Colour');
    const dated = run(
      history,
      {
        do: 'write',
        id: 'x',
        date: { day: '2026-12-03', style: 'long' },
        text: '3 December 2026',
        width: 90,
      },
      sizes,
    );
    assert.equal(undoTitle(dated), 'Undo Change Date');
    // The same again changes nothing, and is no step.
    assert.equal(
      run(history, { do: 'write', id: 'x', text: 'Paid', width: 30 }, sizes),
      history,
    );
  });

  test('only a text is written to, and never past what a job takes', () => {
    const tick = {
      id: 't',
      kind: 'tick',
      page: 0,
      box: [1, 1, 14, 14],
    } as Thing;
    const history = historyOf([tick]);
    assert.equal(
      run(history, { do: 'write', id: 't', text: 'x', width: 9 }, sizes),
      history,
    );
    const [long] = run(
      historyOf([text()]),
      { do: 'write', id: 'x', text: 'b'.repeat(5_000), width: 500 },
      sizes,
    ).now;
    assert.equal(long.kind === 'text' && long.text.length, 2_000);
    const [big] = run(
      historyOf([text()]),
      { do: 'write', id: 'x', size: 1e9, width: 30 },
      sizes,
    ).now;
    assert.ok(big.kind === 'text' && big.size <= TEXT_SIZES.max);
  });

  test('placed onto a line smaller than it was carried, its size follows', () => {
    const carried = {
      kind: 'text',
      text: '2 Dec 2026',
      size: 20,
      width: 100,
      height: 24,
    } as const;
    const thing = placed(carried, 0, [10, 10, 50, 12]);
    assert.ok(thing.kind === 'text');
    assert.equal(thing.size, 10);
    const same = placed(carried, 0, [10, 10, 100, 24]);
    assert.equal(same.kind === 'text' && same.size, 20);
  });
});

describe('what is kept and sent', () => {
  test('a tab keeps a text’s colour and date; anything else in them goes', () => {
    const [kept, odd] = readThings(
      [
        {
          ...text(),
          colour: 'blue',
          date: { day: '2026-12-02', style: 'medium' },
        },
        {
          ...text({ id: 'y' }),
          colour: 'red',
          date: { day: 'soon', style: 'medium' },
        },
      ],
      sizes,
    );
    assert.ok(kept.kind === 'text');
    assert.equal(kept.colour, 'blue');
    assert.deepEqual(kept.date, { day: '2026-12-02', style: 'medium' });
    assert.ok(odd.kind === 'text');
    assert.equal(odd.colour, undefined);
    assert.equal(odd.date, undefined);
  });

  test('a job takes black or blue text, and nothing else', () => {
    const job = (colour: unknown) => ({
      kind: 'place',
      input: '/tmp/in.pdf',
      things: [
        {
          kind: 'text',
          page: 0,
          box: [1, 1, 20, 12],
          text: 'Hi',
          size: 10,
          ...(colour !== undefined && { colour }),
        },
      ],
      fields: [],
      flatten: false,
    });
    for (const good of [undefined, 'black', 'blue']) {
      const checked = checkJob(job(good));
      assert.ok(checked?.kind === 'place', String(good));
      assert.equal(
        checked.things[0].kind === 'text' && checked.things[0].colour,
        good ?? undefined,
      );
    }
    for (const bad of ['red', '#ff0000', 1, null, { r: 1 }])
      assert.equal(checkJob(job(bad)), null, String(bad));
  });

  test('the file writes black as it always did, and blue as a signature’s', () => {
    assert.equal(textFill(), '0 g');
    assert.equal(textFill('black'), '0 g');
    assert.equal(textFill('blue'), '0.098 0.2353 0.7216 rg');
  });
});

describe('the Mac’s locale', () => {
  function locales(given?: () => string) {
    const handlers = new Map<string, (page: PdfPage) => unknown>();
    registerPdfIpc({
      handleFrom: (channel, fn) => {
        handlers.set(channel, fn as never);
      },
      docs: {} as PdfDocs,
      secrets: new PdfSecrets(),
      ...(given && { locale: given }),
    });
    const page = { id: 1, once: () => {}, on: () => {} } as PdfPage;
    return () => handlers.get(PDF_IPC.locale)!(page);
  }

  test('is said as a plain tag, or not at all', () => {
    assert.equal(locales(() => 'en-GB')(), 'en-GB');
    assert.equal(locales(() => 'zh-Hant_TW')(), 'zh-Hant_TW');
    assert.equal(locales(() => 'en"; drop')(), '');
    assert.equal(locales(() => '')(), '');
    assert.equal(locales()(), '');
  });
});
