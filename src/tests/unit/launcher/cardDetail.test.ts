// The lines under a run's title on its launcher card: each line the core
// broke its note into on its own, and a long saved name cut in the middle
// so the size after it stays in view.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { sizesSaid } from 'offlane-core/shared/launcher/quickJobs';
import { savedAwayLine } from 'offlane-core/shared/saveTargets';
import {
  CARD_NAME_LETTERS,
  detailLines,
  middleCut,
  shortNames,
} from '../../../shared/launcher/cardDetail';

const LONG =
  'Quarterly report for the board meeting with every appendix and the final reviewed figures-v3.pdf';
const SHORT = 'notes.pdf';

/** Where and why, as the core says it of a folder Offlane can't save in. */
const REASON =
  savedAwayLine({
    savedTo: 'download-folder',
    savedWhy: 'unwritable',
  }) ?? '';

/** The size of a compressed file, as the core says it. */
const SIZES = sizesSaid([{ inputSize: 244_000_000, outputSize: 61_000_000 }], {
  smaller: true,
});

/** A finished run's note as the core puts it together. */
const noteOf = (name: string, unwritable: boolean) => {
  const saved = `Saved as ${name} (${SIZES}).`;
  return unwritable ? `${REASON}\n${saved}` : saved;
};

describe('a run’s note in lines', () => {
  test('the core’s wording is what is checked here', () => {
    assert.equal(
      REASON,
      'Saved in your Download Folder: Offlane can’t save in that folder.',
    );
    assert.equal(SIZES, '61 MB, 75% smaller');
  });

  test('the reason is a line of its own, then what was saved', () => {
    assert.deepEqual(detailLines(noteOf(SHORT, true)), [
      REASON,
      `Saved as ${SHORT} (${SIZES}).`,
    ]);
  });

  test('one line stays one, and blank lines and spaces about them go', () => {
    assert.deepEqual(detailLines(noteOf(SHORT, false)), [
      `Saved as ${SHORT} (${SIZES}).`,
    ]);
    assert.deepEqual(detailLines('  45%\r\n\n  It can take a few minutes. '), [
      '45%',
      'It can take a few minutes.',
    ]);
    assert.deepEqual(detailLines(''), []);
    assert.deepEqual(detailLines('\n \n'), []);
  });

  test('a note far too long for the card is drawn only in part', () => {
    const lines = detailLines('line\n'.repeat(50));
    assert.equal(lines.length, 4);
    const [only] = detailLines('x'.repeat(100_000));
    assert.equal(only?.length, 2000);
  });
});

describe('a long saved name, cut in the middle', () => {
  test('as the held file’s chip cuts one: its start, then its end', () => {
    const cut = middleCut(LONG);
    // A space before the cut goes, so it may be a letter shorter.
    assert.ok(Array.from(cut).length <= CARD_NAME_LETTERS);
    assert.ok(Array.from(cut).length >= CARD_NAME_LETTERS - 1);
    assert.ok(cut.startsWith('Quarterly report for'));
    assert.ok(cut.endsWith('…s-v3.pdf'), cut);
    assert.equal(middleCut(SHORT), SHORT);
    assert.equal(middleCut('x'.repeat(CARD_NAME_LETTERS)), 'x'.repeat(40));
  });

  test('a name with no extension keeps its last letters', () => {
    const cut = middleCut('a'.repeat(60) + 'WXYZ');
    assert.equal(Array.from(cut).length, CARD_NAME_LETTERS);
    assert.ok(cut.endsWith('…WXYZ'));
  });

  test('letters made of two halves are never split', () => {
    const cut = middleCut('📄'.repeat(60) + '.pdf');
    assert.equal(Array.from(cut).length, CARD_NAME_LETTERS);
    assert.ok(cut.isWellFormed());
  });

  test('the size and how much smaller stay after it', () => {
    const line = `Saved as ${LONG} (${SIZES}).`;
    assert.equal(shortNames(line), `Saved as ${middleCut(LONG)} (${SIZES}).`);
    assert.ok(shortNames(line).length < line.length);
  });

  test('a short name, or a line with no size, is left as it is', () => {
    const short = `Saved as ${SHORT} (${SIZES}).`;
    assert.equal(shortNames(short), short);
    assert.equal(shortNames(`Saved as ${LONG}.`), `Saved as ${LONG}.`);
    assert.equal(shortNames(REASON), REASON);
  });

  test('every size the core says marks where the names end', () => {
    for (const ran of [
      [{ outputSize: 1 }],
      [{ outputSize: 999 }],
      [{ outputSize: 1_234_567 }],
      [{ outputSize: 5_000_000_000 }],
      [{ outputSize: 2_000 }, { outputSize: 3_000 }],
    ]) {
      const sizes = sizesSaid(ran);
      if (sizes === null) assert.fail('each size is known');
      const line = `Saved as ${LONG} (${sizes}) in the Download Folder.`;
      assert.equal(
        shortNames(line),
        `Saved as ${middleCut(LONG)} (${sizes}) in the Download Folder.`,
        sizes,
      );
    }
  });
});
