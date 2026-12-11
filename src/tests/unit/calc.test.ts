import assert from 'node:assert/strict';
import { test } from 'node:test';

import { calculate } from '../../shared/launcher/calc';
import { placeNames, placeOf } from 'offlane-core/shared/launcher/calc/cities';
import { looksNumeric } from 'offlane-core/shared/launcher/calc/nl';
import { numberStyle } from 'offlane-core/shared/launcher/calc/numbers';
import {
  checkAnswer,
  type Moment,
} from 'offlane-core/shared/launcher/calc/types';

const result = (input: string, locale = 'en-US') =>
  calculate(input, locale)?.result ?? null;

/** What is typed, and the answer shown (en-US). */
const golden: [string, string][] = [
  // Sums
  ['=2+2', '4'],
  ['2+2', '4'],
  ['2 + 3 * 4', '14'],
  ['(2+3)*4', '20'],
  ['0.1+0.2', '0.3'],
  ['1/3', '0.3333333333'],
  ['1920x1080', '2,073,600'],
  ['12 × 3 ÷ 4', '9'],
  ['10 − 4', '6'],
  ['1,234.5 + 1', '1,235.5'],
  ['2^10', '1,024'],
  ['2**10', '1,024'],
  ['5²', '25'],
  ['5!', '120'],
  ['10 % 3', '1'],
  ['10 mod 3', '1'],
  ['17%5', '2'],
  ['3(4+1)', '15'],
  ['(1+2)(3+4)', '21'],
  ['-5 + 3', '-2'],
  ['2^64', '1.844674407E19'],
  ['=42', '42'],
  ['20k * 3', '60,000'],
  ['2 million / 4', '500,000'],
  ['2+2=', '4'],
  ['what is 6 times 7?', '42'],
  ['100 divided by 8', '12.5'],
  ['3 to the power of 4', '81'],
  // Functions and constants
  ['sqrt(16)', '4'],
  ['sqrt 16', '4'],
  ['√16', '4'],
  ['square root of 81', '9'],
  ['cube root of 27', '3'],
  ['2 pi', '6.283185307'],
  ['sin(30°)', '0.5'],
  ['sin(pi/2)', '1'],
  ['log(1000)', '3'],
  ['log(8, 2)', '3'],
  ['ln(e)', '1'],
  ['max(1,500)', '500'],
  ['round(2.567, 2)', '2.57'],
  ['average of 1, 2 and 6', '3'],
  // Percentages
  ['20% of 80', '16'],
  ['80 + 20%', '96'],
  ['80 - 20%', '64'],
  ['100 + 50 + 10%', '165'],
  ['50% + 10', '10.5'],
  ['80 + 20% + 10', '106'],
  ['80 + 20% * 50', '90'],
  ['200 * 15%', '30'],
  ['20% off 60', '48'],
  ['15% tip on 80', '12'],
  ['30 as a % of 120', '25%'],
  ['30 is what percent of 120', '25%'],
  ['what percent of 120 is 30', '25%'],
  ['% change from 50 to 75', '50%'],
  ['half of 90', '45'],
  ['a third of 90', '30'],
  // Units
  ['45 mb in kb', '45,000 KB'],
  ['1.5 GB to MB', '1,500 MB'],
  ['1 GiB in MB', '1,073.741824 MB'],
  ['100 Mb in MB', '12.5 MB'],
  ['100 mbps in mb/s', '12.5 MB/s'],
  ['5 km to mi', '3.106855961 mi'],
  ['5 km in miles', '3.106855961 mi'],
  ['10 in in cm', '25.4 cm'],
  ['10 in to cm', '25.4 cm'],
  ['5 ft 10 in in cm', '177.8 cm'],
  ['5\'10" in cm', '177.8 cm'],
  ['5 ft in in', '60 in'],
  ['60 mph in km/h', '96.56064 km/h'],
  ['60 miles per hour in km/h', '96.56064 km/h'],
  ['1h 20m in min', '80 min'],
  ['90 min in hours', '1.5 h'],
  ['2 weeks in days', '14 days'],
  ['150 lbs in kg', '68.0388555 kg'],
  ['2 acres in m2', '8,093.712845 m²'],
  ['500 kcal in kJ', '2,092 kJ'],
  ['72 f in c', '22.22222222 °C'],
  ['-40 °F in °C', '-40 °C'],
  ['100 degrees celsius to fahrenheit', '212 °F'],
  ['300 K in c', '26.85 °C'],
  ['5 km + 300 m', '5.3 km'],
  ['2 km x 3 km', '6 km²'],
  ['100 km / 2 h', '50 km/h'],
  ['100 km / (50 km/h)', '2 h'],
  ['5 km + 10%', '5.5 km'],
  ['180 deg in rad', '3.141592654 rad'],
];

for (const [input, expected] of golden) {
  test(`${input} is ${expected}`, () => assert.equal(result(input), expected));
}

/** In other locales: what is typed, and the answer shown. */
const elsewhere: [string, string, string][] = [
  ['de-DE', '2,5 * 4', '10'],
  ['de-DE', '1.234,5 + 1', '1.235,5'],
  ['de-DE', '1.500 * 2', '3.000'],
  ['de-DE', '1.5 * 2', '3'],
  ['de-DE', '10 / 4', '2,5'],
  ['de-DE', 'max(1,5; 2,5)', '2,5'],
  ['de-DE', '2,5 km in m', '2.500 m'],
  ['de-DE', '19% of 49,90', '9,481'],
  ['fr-FR', '1 234,5 + 1', '1\u202f235,5'],
  // The Swiss grouping mark is ’ in some ICU versions and ' in others, so
  // the answer uses whichever the running ICU gives.
  [
    'de-CH',
    "1'234.5 + 1",
    `1${new Intl.NumberFormat('de-CH').format(1000).charAt(1)}235.5`,
  ],
  ['en-IN', '1,00,000 * 2', '2,00,000'],
  ['en-DE', '2,5 * 2', '5'],
  ['ar-EG', '1000 * 2', '2,000'],
  ['not a locale', '1000 * 2', '2,000'],
];

for (const [locale, input, expected] of elsewhere) {
  test(`${locale}: ${input} is ${expected}`, () =>
    assert.equal(result(input, locale), expected));
}

test('a sum still being typed has the answer so far', () => {
  for (const [input, expected] of [
    ['5840+1885+2399+674+6942+7351+1150+', '26,241'],
    ['5840+1885+2399+674+6942+7351+1150 + ', '26,241'],
    ['2+3*', '5'],
    ['10-4-', '6'],
    ['8/2/', '4'],
    ['2^3^', '8'],
    ['5 x 3 x', '15'],
    ['2 + 3 +-', '5'],
    ['2+3.', '5'],
    ['(2+3', '5'],
    ['2*(3+4', '14'],
    ['2+3*(', '5'],
    ['2+3+sqrt(', '5'],
    ['sqrt(16', '4'],
    ['max(1, 5,', '5'],
    ['80 + 20% +', '96'],
    ['5 plus 3 plus', '8'],
    ['5 km + 300 m +', '5.3 km'],
    ['5 km + 300 m to', '5.3 km'],
    ['5 km + 300 m in', '5.3 km'],
    ['10 in in cm', '25.4 cm'],
    ['5 in + 3 in', '8 in'],
  ]) {
    assert.equal(result(input), expected, input);
  }
  assert.equal(calculate('2+3+', 'en-US')?.expression, '2 + 3');
  assert.equal(result('2,5+1,', 'de-DE'), '3,5');
});

test('an answer stays as a sum is typed, key by key', () => {
  const sum = '5840+1885+2399+674+6942+7351+1150+';
  for (let end = '5840+1'.length; end <= sum.length; end += 1) {
    assert.notEqual(result(sum.slice(0, end)), null, sum.slice(0, end));
  }
  // Brackets however deep.
  assert.equal(result(`=${'('.repeat(150)}1${')'.repeat(40)}`), '1');
});

test('what isn’t a calculation has no answer', () => {
  for (const input of [
    '',
    '=',
    '42',
    '-5',
    '60 km/h',
    '5 m^2',
    '7zip',
    '1password',
    '3d model',
    'mp4 to mp3',
    'video to gif',
    '4k video',
    '2024-01-05',
    '05/12/2024',
    '555-123-4567',
    '192.168.1.1',
    '0x1f',
    '2 +',
    '+',
    '2024-',
    '2 x',
    '45 mb to',
    '2)+',
    '(2',
    '2)',
    '2 3',
    '5 m 2',
    '5 km in hours',
    '5 in kg',
    '1/0',
    'sqrt(-4)',
    '1,5+2',
  ]) {
    assert.equal(result(input), null, input);
  }
});

test('an amount alone is given in the other system’s unit', () => {
  for (const [input, expected] of [
    ['5 km', '3.106855961 mi'],
    ['6ft', '1.8288 m'],
    ['6 feet', '1.8288 m'],
    ['5 kg', '11.02311311 lb'],
    // An operator at the end is left out as a sum is typed.
    ['5 km +', '3.106855961 mi'],
  ]) {
    assert.equal(result(input), expected, input);
    // The same in every Region.
    assert.equal(result(input, 'en-GB'), expected, input);
  }
  assert.equal(calculate('6ft', 'en-US')?.expression, '6 ft to meter');
});

test('nothing but sums is run', () => {
  for (const input of [
    'evaluate("2+2")',
    'import({a: 1})',
    'createUnit("foo")',
    'parse("2")',
    '=[1,2,3]',
    '=1:10',
    '=a=1',
    '=1;2',
    '="text"',
    '=ones(10000,10000)',
    '=(2).constructor',
    '=cos.constructor("return 1")()',
    '=combinations(1e9, 5e8)',
    '=config({})',
    `=${'9'.repeat(300)}`,
  ]) {
    assert.equal(result(input), null, input);
  }
  // Still itself afterwards.
  assert.equal(result('2+2'), '4');
});

test('what only looks like a time or a date has no answer', () => {
  for (const input of [
    'time machine',
    'time zone',
    'real time',
    'now playing',
    'next.js',
    'next',
    'today',
    'days',
    'photos from 2024',
    'notes from today',
    'report 2024-01-05 - final',
    '2 weeks notice',
    '5pm meeting notes',
    '5pm',
    '16:9',
    '2:30',
    '30 fps',
    '1920x1080 wallpaper',
    'mp4 at 30fps',
    '100 mb in video',
    'dec 25',
    'friday',
  ]) {
    assert.equal(calculate(input, 'en-US', delhi), null, input);
  }
});

test('long nonsense is quick', () => {
  const started = performance.now();
  for (const piece of [
    '1 a ',
    '1h',
    '1:',
    '1 ',
    'a ',
    '1, and ',
    '9',
    '5pm in ',
  ]) {
    calculate(piece.repeat(200).slice(0, 199), 'en-US', delhi);
    calculate(`${piece.repeat(200).slice(0, 190)}!!`, 'en-US', delhi);
  }
  assert.ok(performance.now() - started < 500);
});

test('a long sum is quick', () => {
  const started = performance.now();
  for (const input of ['9^9^9^9^9', '170!!!!!!', `1${'+1'.repeat(99)}`]) {
    calculate(`=${input}`, 'en-US');
  }
  assert.ok(performance.now() - started < 500);
});

test('copies the answer ungrouped, in the locale', () => {
  assert.deepEqual(calculate('1000 * 1234.5', 'de-DE'), {
    result: '1.234.500',
    copy: '1234500',
    expression: '1000 × 1234,5',
  });
  assert.equal(calculate('45 mb in kb', 'en-US')?.copy, '45000 KB');
});

test('says what it read', () => {
  const read = (input: string) => calculate(input, 'en-US')?.expression;
  assert.equal(read('20% of 80'), '20% × 80');
  assert.equal(read('80+20%'), '80 + 20%');
  assert.equal(read('45 mb in kb'), '45 MB → KB');
  assert.equal(read('5 ft 10 in in cm'), '(5 ft + 10 in) → cm');
  assert.equal(read('72 f in c'), '72 °F → °C');
  assert.equal(read('30 as a % of 120'), '30 ÷ 120 → %');
  assert.equal(read('10 % 3'), '10 mod 3');
  assert.equal(read('-5+3'), '-5 + 3');
  assert.equal(read('sqrt 16'), 'sqrt 16');
});

test('the engine is wanted only for what could be a sum', () => {
  for (const yes of [
    '=2+2',
    '2',
    '(1',
    '.5*2',
    'sqrt 16',
    'pi*2',
    '20% of 8',
    'half of 9',
  ]) {
    assert.ok(looksNumeric(yes), yes);
  }
  for (const no of [
    '',
    'safari',
    'mp4 to mp3',
    'trim video',
    'half',
    '- -',
    'x'.repeat(300),
  ]) {
    assert.ok(!looksNumeric(no), no);
  }
});

test('an answer from outside is checked', () => {
  const answer = { result: '4', copy: '4', expression: '2 + 2' };
  assert.deepEqual(checkAnswer({ ...answer, more: 1 }), answer);
  for (const bad of [
    null,
    'x',
    {},
    { ...answer, copy: '' },
    { ...answer, copy: 4 },
    { ...answer, copy: 'rm -rf ~\n' },
    { ...answer, expression: 'x'.repeat(1001) },
  ]) {
    assert.equal(checkAnswer(bad), null);
  }
});

/** Monday 30 November 2026, 5:30 in the afternoon in Delhi (noon UTC). */
const delhi: Moment = {
  now: Date.UTC(2026, 10, 30, 12, 0),
  timeZone: 'Asia/Kolkata',
};

/** Video sums: what is typed, the answer shown, and the tool offered. */
const media: [string, string | null, string?][] = [
  ['2:30 at 30fps', '4,500 frames'],
  ['2:30 @ 30 fps in frames', '4,500 frames'],
  ['30fps 2:30 frames', '4,500 frames'],
  ['1h 20m at 24 fps', '115,200 frames'],
  ['10 s at 23.976 fps', '≈240 frames'],
  ['1001 s at 29.97 fps', '30,000 frames'],
  ['4500 frames at 30 fps', '00:02:30:00'],
  ['4510 frames at 30 fps', '00:02:30:10'],
  ['90 frames at 60 fps in seconds', '1.5 s'],
  ['01:02:03:04 at 25fps', '93,079 frames'],
  ['00:00:10:12 at 24 fps in s', '10.5 s'],
  ['00:00:10:24 at 24 fps', null],
  ['2:75 at 30fps', null],
  ['8 Mbps * 4 min', '240 MB', 'compress-video'],
  ['8 Mbps for 4:00', '240 MB', 'compress-video'],
  ['1h30m at 5 mbps', '3.375 GB', 'compress-video'],
  ['128 kbps x 3:30', '3.36 MB', 'compress-video'],
  ['10 MB/s for 1 min', '600 MB', 'compress-video'],
  ['(8 Mbps + 2 Mbps) * 4 min', '300 MB'],
  ['100 MB in 3 min', '≈4.44 Mbps', 'compress-video'],
  ['25 MB over 2:30', '≈1.33 Mbps', 'compress-video'],
  ['60 MB in 1 min', '8 Mbps', 'compress-video'],
  ['100 MB at 8 Mbps', '1:40', 'compress-video'],
  ['2:30 in s', '150 s'],
  ['1:30:00 in min', '90 min'],
  ['16:9 of 1080', '1920×1080', 'change-aspect-ratio'],
  ['16:9 of 1080p', '1920×1080', 'change-aspect-ratio'],
  ['9:16 of 1080', '1080×1920', 'change-aspect-ratio'],
  ['4:5 of 1080', '1080×1350', 'change-aspect-ratio'],
  ['1280 wide at 16:9', '1280×720', 'change-aspect-ratio'],
  ['16:9 of 1920 wide', '1920×1080', 'change-aspect-ratio'],
  ['2.39:1 of 1080', '≈2582×1080', 'change-aspect-ratio'],
  ['1350x1080 ratio', '5:4', 'change-aspect-ratio'],
  ['aspect ratio of 1920x1080', '16:9', 'change-aspect-ratio'],
  ['1366x768 aspect ratio', '683:384 (≈16:9)', 'change-aspect-ratio'],
  ['45 mb in kb', '45,000 KB'],
];

for (const [input, expected, tool] of media) {
  test(`${input} is ${expected}`, () => {
    const answer = calculate(input, 'en-US', delhi);
    assert.equal(answer?.result ?? null, expected);
    assert.equal(answer?.tool, tool);
  });
}

/** Times and dates (en-US, in Delhi). */
const times: [string, string | null][] = [
  ['5pm london in sf', '9:00 AM'],
  ['5pm ldn to sf', '9:00 AM'],
  ['5:30 pm nyc in tokyo', '7:30 AM (next day)'],
  ['17:00 london in sf', '9:00 AM'],
  ['london 5pm in sf', '9:00 AM'],
  ['5pm in london', '11:30 AM'],
  ['9am sf', '10:30 PM'],
  ['noon utc in ist', '5:30 PM'],
  ['2am london in los angeles', '6:00 PM (day before)'],
  ['9am utc+5:45 in utc', '3:15 AM'],
  ['time in tokyo', '9:00 PM'],
  ['what time is it in New York?', '7:00 AM'],
  ['tokyo time', '9:00 PM'],
  ['time in são paulo', '9:00 AM'],
  ['time difference between london and tokyo', '+9 h'],
  ['9am to 5:30pm', '8 h 30 min'],
  ['10pm to 6am', '8 h'],
  ['5pm + 90 min', '6:30 PM'],
  ['11pm + 2 hours', '1:00 AM (next day)'],
  ['in 90 min', '7:00 PM'],
  ['days until 25 dec', '25 days'],
  ['how many days until christmas', '25 days'],
  ['days until dec 25th', '25 days'],
  ['days until 1 nov', '336 days'],
  ['weeks until 25 dec', '3 weeks 4 days'],
  ['days since 1 nov', '29 days'],
  ['days since 2026-01-01', '333 days'],
  ['days until 12/25/2026', '25 days'],
  ['days between 25 dec and 5 jan', '11 days'],
  ['25 dec - today', '25 days'],
  ['today + 3 weeks', 'Monday, December 21, 2026'],
  ['3 weeks from today', 'Monday, December 21, 2026'],
  ['in 3 weeks', 'Monday, December 21, 2026'],
  ['2 days ago', 'Saturday, November 28, 2026'],
  ['3 days before christmas', 'Tuesday, December 22, 2026'],
  ['31 jan 2027 + 1 month', 'Sunday, February 28, 2027'],
  ['dec 25 + 1 year and 2 days', 'Monday, December 27, 2027'],
  ['next fri', 'Friday, December 4, 2026'],
  ['next monday', 'Monday, December 7, 2026'],
  ['this monday', 'Monday, November 30, 2026'],
  ['last friday', 'Friday, November 27, 2026'],
  ['what day is 25 dec', 'Friday, December 25, 2026'],
  ['days until 29 feb', '456 days'],
  ['days until 31 feb', null],
  ['5pm atlantis in sf', null],
  ['25:00 london in sf', null],
  ['13pm london in sf', null],
  ['next level', null],
  ['today', null],
  ['friday', null],
  ['london', null],
  ['2 weeks in days', '14 days'],
];

for (const [input, expected] of times) {
  test(`${input} is ${expected}`, () => {
    const answer = calculate(input, 'en-US', delhi);
    assert.equal(answer?.result ?? null, expected);
    if (expected !== null) assert.ok(looksNumeric(input), 'asked at all');
  });
}

test('dates and times are read and written as the locale does', () => {
  const read = (input: string, locale: string) =>
    calculate(input, locale, delhi)?.result;
  assert.equal(read('days until 25.12.2026', 'de-DE'), '25 days');
  assert.equal(read('days until 05/12/2026', 'en-IN'), '5 days');
  assert.equal(read('today + 3 weeks', 'de-DE'), 'Montag, 21. Dezember 2026');
  assert.equal(read('5pm london in sf', 'de-DE'), '9:00');
  assert.equal(
    read('today + 3 weeks', 'nonsense!'),
    'Monday, December 21, 2026',
  );
});

test('times follow clocks as they change', () => {
  // The week between America's change and Europe's: an hour less.
  const march = { now: Date.UTC(2026, 2, 12, 12), timeZone: 'UTC' };
  assert.equal(
    calculate('5pm london in nyc', 'en-US', march)?.result,
    '1:00 PM',
  );
  // Across a change, a day is still a day.
  const spring = {
    now: Date.UTC(2026, 2, 7, 18),
    timeZone: 'America/New_York',
  };
  assert.equal(
    calculate('days until 9 mar', 'en-US', spring)?.result,
    '2 days',
  );
});

test('today is the day where the person is', () => {
  // 2 in the morning on 1 December in Delhi, still 30 November in London.
  const late = Date.UTC(2026, 10, 30, 20, 30);
  const days = (timeZone: string) =>
    calculate('days until 25 dec', 'en-US', { now: late, timeZone })?.result;
  assert.equal(days('Asia/Kolkata'), '24 days');
  assert.equal(days('Europe/London'), '25 days');
});

test('every place has a zone there is', () => {
  assert.ok(placeNames.size >= 200, `${placeNames.size}`);
  for (const name of placeNames) {
    const place = placeOf(name);
    assert.ok(place, name);
    assert.doesNotThrow(
      () => new Intl.DateTimeFormat('en', { timeZone: place.timeZone }),
      place.timeZone,
    );
  }
  assert.equal(placeOf('atlantis'), null);
  assert.equal(placeOf('utc+99'), null);
});

test('times and dates say what they read', () => {
  const read = (input: string) => calculate(input, 'en-US', delhi)?.expression;
  assert.equal(read('5pm ldn in sf'), '5:00 PM London → San Francisco');
  assert.equal(read('5pm in london'), '5:00 PM here → London');
  assert.equal(read('days until 25 dec'), 'Nov 30, 2026 → Dec 25, 2026');
  assert.equal(read('next fri'), 'in 4 days');
  assert.equal(read('100 MB in 3 min'), '100 MB over 3:00');
});

// The decimal sign chosen in Settings, whatever the Region's is.
const styled = (
  input: string,
  setting: 'system' | 'comma' | 'point',
  locale: string,
) => calculate(input, locale, undefined, numberStyle(setting, locale));

test('a decimal comma is read and written where the Region has a point', () => {
  assert.deepEqual(styled('1.234,5 + 1', 'comma', 'en-US'), {
    result: '1.235,5',
    copy: '1235,5',
    expression: '1234,5 + 1',
  });
  assert.equal(styled('10 / 4', 'comma', 'en-US')?.result, '2,5');
  assert.equal(styled('2,5 km in m', 'comma', 'en-US')?.result, '2.500 m');
  assert.equal(styled('max(1,5; 2,5)', 'comma', 'en-US')?.result, '2,5');
});

test('a decimal point is read and written where the Region has a comma', () => {
  assert.deepEqual(styled('1,234.5 + 1', 'point', 'de-DE'), {
    result: '1,235.5',
    copy: '1235.5',
    expression: '1234.5 + 1',
  });
  assert.equal(styled('10 / 4', 'point', 'de-DE')?.result, '2.5');
});

test('the Region’s own signs are kept when none is chosen', () => {
  for (const locale of ['en-US', 'de-DE', 'fr-FR', 'de-CH']) {
    for (const input of ['1000 * 1234.5', '10 / 4', '2^80', '1/3']) {
      assert.deepEqual(
        styled(input, 'system', locale),
        calculate(input, locale),
        `${input} in ${locale}`,
      );
    }
  }
});

test('a Region that groups with spaces keeps them with the sign chosen', () => {
  assert.equal(styled('10 / 4 * 1000', 'comma', 'fr-FR')?.copy, '2500');
  // French groups with a narrow space that doesn't break.
  assert.equal(styled('1 000,5 * 2', 'comma', 'fr-FR')?.result, '2\u202f001');
  assert.equal(styled('1 000.5 * 2', 'point', 'fr-FR')?.result, '2\u202f001');
});

test('a number that could be read two ways is read by the sign chosen', () => {
  // The other sign groups digits in threes: "1.234" is 1234 with a comma.
  assert.equal(styled('1.234 * 2', 'comma', 'en-US')?.copy, '2468');
  assert.equal(styled('1.234 * 2', 'point', 'de-DE')?.copy, '2.468');
  assert.equal(styled('1,234 * 2', 'point', 'de-DE')?.copy, '2468');
  assert.equal(styled('1,234 * 2', 'comma', 'en-US')?.copy, '2,468');
  // A point that can't be grouping is a decimal sign, whichever is chosen.
  assert.equal(styled('1.5 * 2', 'comma', 'en-US')?.result, '3');
  assert.equal(styled('0.5 + 1', 'comma', 'en-US')?.result, '1,5');
});

test('what is written with the wrong sign is no calculation', () => {
  assert.equal(styled('1,5 * 2', 'point', 'de-DE'), null);
  assert.equal(styled('1.234,5 + 1', 'point', 'de-DE'), null);
  assert.equal(styled('1,234.5 + 1', 'comma', 'en-US'), null);
});

test('what is copied has the sign chosen, and can be typed back', () => {
  for (const [setting, locale] of [
    ['comma', 'en-US'],
    ['point', 'de-DE'],
    ['comma', 'fr-FR'],
    ['point', 'de-CH'],
  ] as const) {
    const sign = setting === 'comma' ? ',' : '.';
    for (const input of ['10 / 4', '1/3', '2^80', '1e-9 * 2', '1000 / 8']) {
      const answer = styled(input, setting, locale);
      assert.ok(answer, `${input} has an answer`);
      const other = sign === ',' ? '.' : ',';
      assert.ok(!answer.copy.includes(other), `${answer.copy} has no ${other}`);
      for (const text of [answer.copy, answer.result]) {
        assert.equal(
          styled(`${text} * 1`, setting, locale)?.copy,
          answer.copy,
          `${text} is read back (${setting}, ${locale})`,
        );
      }
    }
  }
  assert.equal(styled('1/3', 'comma', 'en-US')?.copy, '0,3333333333');
  assert.equal(styled('2^80', 'comma', 'en-US')?.copy, '1,20892582E24');
});

test('video sums and time spans are written with the sign chosen', () => {
  assert.equal(
    styled('100 MB in 2:30', 'comma', 'en-US')?.result,
    '≈5,33 Mbps',
  );
  assert.equal(styled('1,5 h + 30 min', 'comma', 'en-US')?.result, '2 h');
  assert.equal(styled('1,5 h + 30 min', 'point', 'de-DE'), null);
});
