// A phrase's rows as the list draws them: under the phrase's title, a row
// with a dial drawn as its scale and read aloud as one, and the terminal
// command it stands for at the footer's left. Drawn to markup, as the page
// would draw it before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type {
  DialStop,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';
import { dialFace, type DialHold } from '../../../shared/launcher/dialRow';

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
const { Footer } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');

const stop = (label: string, title: string, note: string): DialStop => ({
  label,
  title,
  note,
  command: `caffeinate -di -t ${label}`,
});

const dialRow: LauncherItem = {
  id: 'phrase:dont-sleep:dial',
  source: 'phrase',
  title: 'For 2 Hours',
  subtitle: 'Until 13:35',
  actions: ['stay-awake', 'stay-awake-screen-off'],
  command: 'caffeinate -di -t 7200',
  dial: {
    stops: [
      stop('15m', 'For 15 Minutes', 'Until 11:50'),
      stop('1h', 'For 1 Hour', 'Until 12:35'),
      stop('2h', 'For 2 Hours', 'Until 13:35'),
      { label: '∞', title: 'For Eternity', note: 'Until you stop it' },
    ],
    at: 2,
  },
};

const untilRow: LauncherItem = {
  id: 'phrase:dont-sleep:until',
  source: 'phrase',
  title: 'Until Something Finishes…',
  subtitle: 'Choose an app',
  actions: ['stay-awake'],
};

const draw = (hold: DialHold | null = null, selected = 0) =>
  renderToStaticMarkup(
    createElement(ResultList, {
      sections: [{ heading: 'Don’t Sleep', items: [dialRow, untilRow] }],
      selected,
      onSelect: () => {},
      onRun: () => {},
      dialOf: (item) => dialFace(item, hold, 'dont sleep'),
    }),
  );

/** The option elements' opening tags, in order. */
const options = (markup: string) =>
  [...markup.matchAll(/<div[^>]*role="option"[^>]*>/g)].map(([tag]) => tag);

describe('a phrase’s rows in the list', () => {
  test('are under the phrase’s title, in the order given', () => {
    const markup = draw();
    assert.match(markup, />Don’t Sleep<\/p>/);
    const tags = options(markup);
    assert.equal(tags.length, 2);
    assert.match(tags[0], /data-item="phrase:dont-sleep:dial"/);
    assert.match(tags[1], /data-item="phrase:dont-sleep:until"/);
  });

  test('a dial is read as one: its stop, where it is, and how to move it', () => {
    const markup = draw();
    const [dial, plain] = options(markup);
    // Named by its section's heading, as it starts the section, and by its
    // own spoken name, which is never read on its own.
    assert.match(
      dial,
      /aria-labelledby="launcher-results-heading-0 launcher-result-0-name"/,
    );
    assert.match(
      markup,
      /<span id="launcher-result-0-name" hidden="">For 2 Hours, Until 13:35, 3 of 4<\/span>/,
    );
    // Said once: the button inside it says only what a press does.
    assert.doesNotMatch(markup, /<button[^>]*aria-label="For 2 Hours/);
    // How to move it; the phrase's title is in its name.
    assert.match(dial, /aria-description="← and → change it"/);
    assert.match(dial, /h-launcher-dial\b/);
    // A row with no dial is a row as any other.
    assert.doesNotMatch(plain, /aria-label=/);
    assert.match(plain, /h-launcher-row\b/);
  });

  test('a dial draws each stop’s label, one knob, and the stop moved to', () => {
    const markup = draw({ query: 'dont sleep', itemId: dialRow.id, at: 3 });
    assert.equal(markup.match(/size-launcher-dial-knob/g)?.length, 1);
    for (const label of ['15m', '1h', '2h', '∞']) {
      assert.match(markup, new RegExp(`>${label}</span>`));
    }
    assert.match(markup, />For Eternity<\/span>/);
    assert.match(markup, />Until you stop it<\/span>/);
    // The scale isn't read on its own: the row says it all.
    assert.match(markup, /aria-hidden="true" class="mt-3 flex"/);
    // Filled up to the knob: the three lines before the last stop.
    assert.equal(markup.match(/bg-brand\b/g)?.length, 6);
  });

  test('a face without dials draws the row with its title', () => {
    const markup = renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Don’t Sleep', items: [dialRow] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
      }),
    );
    assert.match(markup, />For 2 Hours<\/span>/);
    assert.doesNotMatch(markup, /launcher-dial/);
  });
});

describe('the footer of a row that stands for a terminal command', () => {
  const footer = (props: Partial<Parameters<typeof Footer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Footer, {
        item: dialRow,
        toast: null,
        command: 'caffeinate -di -t 7200',
        ...props,
      }),
    );

  test('shows the command at the left, as plain text, and how to move the dial', () => {
    const markup = footer();
    assert.match(markup, /<code[^>]*>caffeinate -di -t 7200<\/code>/);
    assert.match(markup, />Adjust<\/span>/);
    assert.match(markup, /<kbd[^>]*>←<\/kbd><kbd[^>]*>→<\/kbd>/);
  });

  test('a note takes its place while there is one', () => {
    const markup = footer({ toast: 'The Mac stays awake until 13:35' });
    assert.match(markup, /The Mac stays awake until 13:35/);
    assert.doesNotMatch(markup, /<code/);
  });

  test('a row with neither shows neither', () => {
    const markup = footer({
      item: untilRow,
      command: undefined,
    });
    assert.doesNotMatch(markup, /<code|Adjust/);
  });
});
