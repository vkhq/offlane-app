// Recordings made in the page: written a piece at a time, only by the page
// that started them, kept through a crash and offered once afterwards.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  Recordings,
  maxPieceBytes,
  recordingName,
} from '../../main/tools/recordings';
import { leftoverQuestion } from '../../renderer/toolkit/leftover';
import { localOwner, ownerKey, pageOf } from 'offlane-core/shared/core/owner';
import { freshDir } from '../fixtures/texts';

const page = localOwner(7);
const otherPage = localOwner(8);
const when = new Date(2026, 10, 20, 9, 5, 7);
const bytes = (...values: number[]) => new Uint8Array(values);

/** A recording begun and given some pieces, as if the app then crashed:
 *  never finished. Its folder's name is its id. */
function unfinished(dir: string, at = when, pieces = [bytes(1, 2), bytes(3)]) {
  const before = new Recordings(dir);
  const id = before.begin(page, 'audio/webm;codecs=opus', at);
  for (const piece of pieces) before.append(page, id, piece);
  return id;
}

/** The app started again: what is left is found, as main does. */
function restart(dir: string) {
  const recordings = new Recordings(dir);
  recordings.sweep();
  recordings.recover();
  return recordings;
}

describe('recordings', () => {
  test('a recording is written as it comes, under a name a person reads', () => {
    const recordings = new Recordings(freshDir('recordings'));
    assert.equal(recordingName(when), 'Recording 2026-11-20 at 09.05.07');
    const id = recordings.begin(page, 'audio/webm;codecs=opus', when);
    recordings.append(page, id, bytes(1, 2));
    recordings.append(page, id, bytes(3));
    const saved = recordings.finish(page, id);
    assert.equal(saved.name, 'Recording 2026-11-20 at 09.05.07.webm');
    assert.equal(saved.type, 'audio/webm');
    assert.equal(saved.size, 3);
    assert.equal(path.basename(saved.path), saved.name);
    assert.deepEqual([...readFileSync(saved.path)], [1, 2, 3]);
    // Finished, its folder holds the recording alone.
    assert.deepEqual(readdirSync(path.dirname(saved.path)), [saved.name]);
    // Two at the same second don't collide: each has its own folder.
    const again = recordings.begin(page, 'audio/mp4', when);
    recordings.append(page, again, bytes(4));
    const second = recordings.finish(page, again);
    assert.ok(second.name.endsWith('.m4a'));
    assert.notEqual(path.dirname(second.path), path.dirname(saved.path));
  });

  test('only audio recordings, and not empty ones', () => {
    const dir = freshDir('recordings-bad');
    const recordings = new Recordings(dir);
    for (const type of ['video/webm', 'text/html', '']) {
      assert.throws(
        () => recordings.begin(page, type),
        /can't save that kind/,
        type,
      );
    }
    const id = recordings.begin(page, 'audio/webm');
    assert.throws(() => recordings.finish(page, id), /empty/);
    // An empty one leaves nothing behind.
    assert.deepEqual(readdirSync(dir), []);
  });

  test('a piece too big, or a recording too long, is refused', () => {
    const recordings = new Recordings(freshDir('recordings-big'));
    const id = recordings.begin(page, 'audio/webm');
    assert.throws(
      () => recordings.append(page, id, new Uint8Array(maxPieceBytes + 1)),
      /Invalid recording/,
    );
    // Within the limit, it still takes more.
    recordings.append(page, id, bytes(1));
    assert.equal(recordings.finish(page, id).size, 1);
  });

  test('only the page that began a recording can touch it', () => {
    const recordings = new Recordings(freshDir('recordings-owner'));
    const id = recordings.begin(page, 'audio/webm');
    recordings.append(page, id, bytes(1));
    for (const act of [
      () => recordings.append(otherPage, id, bytes(2)),
      () => recordings.finish(otherPage, id),
      () => recordings.discard(otherPage, id),
    ]) {
      assert.throws(act, /Invalid recording/);
    }
    // An id never given is refused the same way, saying nothing of it.
    assert.throws(
      () =>
        recordings.append(
          page,
          '00000000-0000-0000-0000-000000000000',
          bytes(1),
        ),
      /Invalid recording/,
    );
    const saved = recordings.finish(page, id);
    assert.deepEqual([...readFileSync(saved.path)], [1]);
    // Finished, it takes nothing more and can't be finished again.
    assert.throws(() => recordings.append(page, id, bytes(2)), /Invalid/);
    assert.throws(() => recordings.finish(page, id), /Invalid/);
  });

  test('a recording thrown away leaves nothing', () => {
    const dir = freshDir('recordings-discard');
    const recordings = new Recordings(dir);
    const id = recordings.begin(page, 'audio/webm');
    recordings.append(page, id, bytes(1));
    recordings.discard(page, id);
    assert.deepEqual(readdirSync(dir), []);
    // Gone, nothing more is written to it.
    assert.throws(() => recordings.append(page, id, bytes(2)), /Invalid/);
    assert.deepEqual(readdirSync(dir), []);
  });

  test('a recording left by a crash is offered once, and kept', () => {
    const dir = freshDir('recordings-keep');
    const id = unfinished(dir);
    const after = restart(dir);
    assert.deepEqual(after.leftover(page), { id, when: when.getTime() });
    // Offered once: not again, to this page or another.
    assert.equal(after.leftover(page), null);
    assert.equal(after.leftover(otherPage), null);
    // Only the page it was offered to can keep it; then it is a file.
    assert.throws(() => after.finish(otherPage, id), /Invalid/);
    // It was offered to be kept as it is, not added to.
    assert.throws(() => after.append(page, id, bytes(9)), /finished/);
    const kept = after.finish(page, id);
    assert.equal(kept.name, 'Recording 2026-11-20 at 09.05.07.webm');
    assert.deepEqual([...readFileSync(kept.path)], [1, 2, 3]);
    // And after another restart, it is a finished recording, not offered.
    assert.equal(restart(dir).leftover(page), null);
    assert.ok(existsSync(kept.path));
  });

  test('the same page number on another connection can’t touch a recording', () => {
    const recordings = new Recordings(freshDir('recordings-connection'));
    const id = recordings.begin(page, 'audio/webm');
    const elsewhere = ownerKey('c7', pageOf(page));
    for (const act of [
      () => recordings.append(elsewhere, id, bytes(2)),
      () => recordings.finish(elsewhere, id),
      () => recordings.discard(elsewhere, id),
    ]) {
      assert.throws(act, /Invalid recording/);
    }
    recordings.append(page, id, bytes(1));
    assert.equal(recordings.finish(page, id).size, 1);
  });

  test('a connection closing keeps what it was recording, to be offered', () => {
    const dir = freshDir('recordings-forget');
    const recordings = new Recordings(dir);
    const theirs = ownerKey('c7', 1);
    const cut = recordings.begin(theirs, 'audio/webm');
    recordings.append(theirs, cut, bytes(5, 6));
    const mine = recordings.begin(page, 'audio/webm');
    recordings.forgetConnection('c7');
    // No longer anyone's to add to, the page that began it included.
    assert.throws(() => recordings.append(theirs, cut, bytes(7)), /Invalid/);
    // Still on disk, and offered to the next page that asks.
    assert.equal(recordings.leftover(otherPage)?.id, cut);
    assert.throws(
      () => recordings.append(otherPage, cut, bytes(7)),
      /finished/,
    );
    const kept = recordings.finish(otherPage, cut);
    assert.deepEqual([...readFileSync(kept.path)], [5, 6]);
    // A recording on another connection carries on.
    recordings.append(page, mine, bytes(1));
    assert.equal(recordings.finish(page, mine).size, 1);
    assert.equal(recordings.leftover(page), null);
  });

  test('a recording left by a crash is offered once, and deleted', () => {
    const dir = freshDir('recordings-delete');
    const id = unfinished(dir);
    const after = restart(dir);
    assert.equal(after.leftover(page)?.id, id);
    after.discard(page, id);
    assert.deepEqual(readdirSync(dir), []);
    assert.equal(restart(dir).leftover(page), null);
  });

  test('one offered and never answered is not offered again', () => {
    const dir = freshDir('recordings-unanswered');
    const id = unfinished(dir);
    assert.equal(restart(dir).leftover(page)?.id, id);
    // The app quit with the question unanswered.
    assert.equal(restart(dir).leftover(page), null);
    // It goes with the day's sweep, as a finished one does.
    const later = new Recordings(dir);
    later.sweep(24 * 60 * 60 * 1000, Date.now() + 25 * 60 * 60 * 1000);
    assert.deepEqual(readdirSync(dir), []);
  });

  test('several left are offered newest first, one at a time', () => {
    const dir = freshDir('recordings-several');
    const older = unfinished(dir, new Date(2026, 10, 19, 8, 0, 0));
    const newer = unfinished(dir, new Date(2026, 10, 20, 8, 0, 0));
    const after = restart(dir);
    assert.equal(after.leftover(page)?.id, newer);
    assert.equal(after.leftover(page)?.id, older);
    assert.equal(after.leftover(page), null);
  });

  test('what this run is recording is never offered as left over', () => {
    const dir = freshDir('recordings-live');
    const recordings = new Recordings(dir);
    const id = recordings.begin(page, 'audio/webm');
    recordings.append(page, id, bytes(1));
    recordings.recover();
    recordings.sweep(0, Date.now() + 30 * 24 * 60 * 60 * 1000, 0);
    assert.equal(recordings.leftover(otherPage), null);
    recordings.append(page, id, bytes(2));
    assert.equal(recordings.finish(page, id).size, 2);
  });

  test('a crash before any sound leaves nothing to offer', () => {
    const dir = freshDir('recordings-nothing');
    unfinished(dir, when, []);
    assert.equal(restart(dir).leftover(page), null);
    assert.deepEqual(readdirSync(dir), []);
  });

  test('what isn’t a recording of ours is never offered', () => {
    const dir = freshDir('recordings-strange');
    const outside = freshDir('outside');
    writeFileSync(path.join(outside, 'Recording secret.webm'), 'secret');
    writeFileSync(path.join(outside, '.unfinished'), String(Date.now()));
    // A link to a folder elsewhere, put where a recording would be.
    symlinkSync(outside, path.join(dir, 'linked'));
    // A folder whose recording is a link to a file elsewhere.
    const linkedFile = path.join(dir, 'linked-file');
    mkdirSync(linkedFile);
    writeFileSync(path.join(linkedFile, '.unfinished'), String(Date.now()));
    symlinkSync(
      path.join(outside, 'Recording secret.webm'),
      path.join(linkedFile, 'Recording 2026-11-20 at 09.05.07.webm'),
    );
    // A folder holding something that isn't a recording.
    const notAudio = path.join(dir, 'not-audio');
    mkdirSync(notAudio);
    writeFileSync(path.join(notAudio, '.unfinished'), String(Date.now()));
    writeFileSync(path.join(notAudio, 'notes.txt'), 'hello');
    // A marker that doesn't hold a time.
    const badMarker = unfinished(dir);
    writeFileSync(path.join(dir, badMarker, '.unfinished'), 'soon');
    assert.equal(restart(dir).leftover(page), null);
    // What was outside is untouched.
    assert.equal(
      readFileSync(path.join(outside, 'Recording secret.webm'), 'utf8'),
      'secret',
    );
  });

  test('old recordings are swept away; unfinished ones are kept a week', () => {
    const dir = freshDir('recordings-sweep');
    const recordings = new Recordings(dir);
    const id = recordings.begin(page, 'audio/webm');
    recordings.append(page, id, bytes(1));
    const finished = recordings.finish(page, id);
    const left = unfinished(dir);
    const hour = 60 * 60 * 1000;
    // A day and a bit later, the finished one is gone; the unfinished one
    // is kept, still to be offered.
    new Recordings(dir).sweep(24 * hour, Date.now() + 25 * hour);
    assert.ok(!existsSync(finished.path));
    assert.ok(existsSync(path.join(dir, left)));
    // After a week, it goes too.
    new Recordings(dir).sweep(24 * hour, Date.now() + 8 * 24 * hour);
    assert.deepEqual(readdirSync(dir), []);
    // A fresh one is kept by the usual sweep.
    const fresh = unfinished(dir);
    utimesSync(path.join(dir, fresh), new Date(), new Date());
    new Recordings(dir).sweep();
    assert.ok(existsSync(path.join(dir, fresh)));
    // Sweeping or recovering a folder that isn't there yet is fine.
    const never = new Recordings(path.join(dir, 'never-made'));
    never.sweep();
    never.recover();
    assert.equal(never.leftover(page), null);
  });
});

describe('the words offering a recording left from before', () => {
  const now = new Date(2026, 10, 20, 15, 0, 0).getTime();
  const at = (day: number, month = 10, year = 2026) =>
    new Date(year, month, day, 10, 42, 0).getTime();

  test('today, yesterday, earlier, another year', () => {
    assert.equal(
      leftoverQuestion(at(20), now, 'en-GB'),
      'A recording from 10:42 wasn’t saved. Keep it?',
    );
    assert.equal(
      leftoverQuestion(at(19), now, 'en-GB'),
      'A recording from yesterday at 10:42 wasn’t saved. Keep it?',
    );
    assert.equal(
      leftoverQuestion(at(14), now, 'en-GB'),
      'A recording from 14 Nov at 10:42 wasn’t saved. Keep it?',
    );
    assert.equal(
      leftoverQuestion(at(30, 11, 2025), now, 'en-GB'),
      'A recording from 30 Dec 2025 at 10:42 wasn’t saved. Keep it?',
    );
  });

  test('yesterday across a month’s end', () => {
    const first = new Date(2026, 11, 1, 9, 0, 0).getTime();
    assert.match(
      leftoverQuestion(at(30), first, 'en-GB'),
      /from yesterday at 10:42/,
    );
  });
});
