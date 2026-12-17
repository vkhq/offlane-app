// SPDX-License-Identifier: GPL-3.0-or-later
// A show of the launcher asked for while its page is still loading (a link
// that comes as the app starts): carried out once the page has loaded,
// once, and not at all for a panel that went meanwhile.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LoadedShow } from '../../../main/launcher/screen/loadedShow';

/** A page that loads when told to. */
const fakePage = (loading = true) => {
  const listeners: (() => void)[] = [];
  return {
    isLoading: () => loading,
    once: (event: 'did-finish-load', listener: () => void) => {
      assert.equal(event, 'did-finish-load');
      listeners.push(listener);
    },
    load: () => {
      loading = false;
      for (const listener of listeners.splice(0)) listener();
    },
    listeners,
  };
};

const counter = () => {
  let shown = 0;
  return { show: () => void (shown += 1), shown: () => shown };
};

test('a page that has loaded is shown at once', () => {
  const page = fakePage(false);
  const { show, shown } = counter();
  const loaded = new LoadedShow();
  loaded.show(page, show);
  assert.equal(shown(), 1);
  assert.equal(loaded.pending(), false);
  assert.equal(page.listeners.length, 0);
});

test('a page still loading is shown only once it has loaded', () => {
  const page = fakePage();
  const { show, shown } = counter();
  const loaded = new LoadedShow();
  loaded.show(page, show);
  assert.equal(shown(), 0);
  assert.equal(loaded.pending(), true);
  page.load();
  assert.equal(shown(), 1);
  assert.equal(loaded.pending(), false);
});

test('more asks while it loads are the same show, carried out once', () => {
  const page = fakePage();
  const { show, shown } = counter();
  const loaded = new LoadedShow();
  loaded.show(page, show);
  loaded.show(page, show);
  loaded.show(page, show);
  assert.equal(page.listeners.length, 1);
  page.load();
  assert.equal(shown(), 1);
  // Loaded, a later ask shows at once, as any show does.
  loaded.show(page, show);
  assert.equal(shown(), 2);
});

test('a show let go of while the page loads is never carried out', () => {
  const page = fakePage();
  const { show, shown } = counter();
  const loaded = new LoadedShow();
  loaded.show(page, show);
  loaded.cancel();
  assert.equal(loaded.pending(), false);
  page.load();
  assert.equal(shown(), 0);
});

test('a new panel’s page, asked for after the old one went, has its own show', () => {
  const old = fakePage();
  const made = fakePage();
  const { show, shown } = counter();
  const loaded = new LoadedShow();
  loaded.show(old, show);
  loaded.cancel();
  loaded.show(made, show);
  // The old page's load, late, shows nothing; the new one's shows once.
  old.load();
  assert.equal(shown(), 0);
  made.load();
  assert.equal(shown(), 1);
});
