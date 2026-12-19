// The launcher's footer says where a held row's run will save its results:
// which rows are asked about, what the page may ask, and the line drawn at
// the footer's left, which ↵'s action names in its description; and, while
// the footer shows ⌘R's hint, the same line on the selected row. Drawn to
// markup, as the page would draw it before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  heldSavesAsk,
  heldSavesParams,
  savesLinePlace,
  shownLine,
} from '../../../shared/launcher/heldSavesTo';
import { describedBy } from '../describedBy';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here; the
// footer needs only the word Compress Video's ↵ is said by.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const tools = new Module(toolsPath);
tools.filename = toolsPath;
tools.loaded = true;
tools.exports = {
  toolEntries: new Map(),
  toolLaunches: new Map([['compress-video', { action: 'Compress' }]]),
};
require.cache[toolsPath] = tools;

const { Footer } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');

const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');

const recipeId = 'ab'.repeat(16);

/** A row offered for what is held. */
const heldRow = (
  key: string,
  extra: Partial<LauncherItem> = {},
): LauncherItem => ({
  id: `held:h1:${key}`,
  source: 'held',
  title: key,
  actions: ['do', 'adjust'],
  does: 'run',
  ...extra,
});

const toolRow = heldRow('compress-video');
const recipeRow = heldRow(`recipe-${recipeId}`, { title: 'Web Pictures' });

describe('which rows say where their run will save', () => {
  test('a held row that runs a tool, or a kept recipe', () => {
    assert.deepEqual(heldSavesAsk(toolRow, false), { row: toolRow.id });
    assert.deepEqual(
      heldSavesAsk(heldRow('compress-video:small@video'), false),
      {
        row: 'held:h1:compress-video:small@video',
      },
    );
    assert.deepEqual(heldSavesAsk(recipeRow, false), { row: recipeRow.id });
  });

  test('as ⌘K’s Run and Save Elsewhere would run it, while that is chosen', () => {
    assert.deepEqual(heldSavesAsk(toolRow, true), {
      row: toolRow.id,
      elsewhere: true,
    });
  });

  test('no row that doesn’t run, or isn’t held', () => {
    for (const item of [
      undefined,
      // Opens its tool rather than running it.
      heldRow('compress-video', { does: 'open' }),
      heldRow('compress-video', { does: undefined }),
      // A File row, a folder's files, and doing two runs again.
      heldRow('file-reveal'),
      heldRow('inside-video'),
      heldRow('again'),
      // The same id, but not a row of what is held.
      { ...toolRow, source: 'tool' } as LauncherItem,
      { ...toolRow, id: 'tool:compress-video' },
      { ...toolRow, id: `${toolRow.id}${'x'.repeat(200)}` },
    ]) {
      assert.equal(heldSavesAsk(item, false), null, JSON.stringify(item));
    }
  });
});

describe('which answer is shown', () => {
  const line = 'Saves beside the original';
  const answer = { ask: { row: toolRow.id }, line };

  test('an answer for the same row stays as it is asked again', () => {
    // Asked again (a show, or the settings changed): the question is the
    // same, so the line stays until the new answer comes.
    assert.equal(shownLine(answer, heldSavesAsk(toolRow, false)), line);
    assert.equal(shownLine(answer, { row: toolRow.id }), line);
    // And the new answer replaces it.
    const again = {
      ask: { row: toolRow.id },
      line: 'Saves to: Download Folder',
    };
    assert.equal(shownLine(again, { row: toolRow.id }), again.line);
  });

  test('an answer for another row, or the other way, is never shown', () => {
    assert.equal(shownLine(answer, { row: recipeRow.id }), null);
    assert.equal(shownLine(answer, { row: toolRow.id, elsewhere: true }), null);
    assert.equal(
      shownLine(
        { ask: { row: toolRow.id, elsewhere: true }, line },
        { row: toolRow.id },
      ),
      null,
    );
    // A row of the next hold has a new id.
    assert.equal(shownLine(answer, { row: 'held:h2:compress-video' }), null);
  });

  test('nothing for no row, or once forgotten', () => {
    assert.equal(shownLine(answer, null), null);
    assert.equal(shownLine(null, { row: toolRow.id }), null);
  });
});

describe('what the page may ask', () => {
  test('a held row that runs, and plainly whether it is for ⌘K’s choice', () => {
    assert.deepEqual(heldSavesParams(toolRow.id, false), { row: toolRow.id });
    assert.deepEqual(heldSavesParams(toolRow.id, undefined), {
      row: toolRow.id,
    });
    assert.deepEqual(heldSavesParams(recipeRow.id, true), {
      row: recipeRow.id,
      elsewhere: true,
    });
  });

  test('nothing else', () => {
    for (const [row, elsewhere] of [
      [undefined, false],
      [7, false],
      [[toolRow.id], false],
      ['held:h1:file-open', false],
      ['held:h1:inside-all', false],
      ['held:h1:again', false],
      ['app:Finder', false],
      [`held:h1:${'a'.repeat(250)}`, false],
      [toolRow.id, 'true'],
      [toolRow.id, null],
    ] as [unknown, unknown][]) {
      assert.throws(
        () => heldSavesParams(row, elsewhere),
        /Invalid request/,
        JSON.stringify([row, elsewhere]),
      );
    }
  });
});

describe('the footer’s line', () => {
  const footer = (props: Partial<Parameters<typeof Footer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Footer, { item: toolRow, toast: null, ...props }),
    );
  /** The element that says what ↵ does. */
  const pill =
    /<span role="group"[^>]*>(?=<span[^>]*>(?:Compress|Run)<\/span><kbd)/;

  test('a tool’s row says where it saves, cut short with its whole text as a tooltip', () => {
    const markup = footer({ savesTo: 'Saves beside the original' });
    assert.match(
      markup,
      /<span id="[^"]+" title="Saves beside the original" class="truncate launcher-saves-to">Saves beside the original<\/span>/,
    );
    // Its colour and size are its own token's, not the note's.
    assert.doesNotMatch(markup, /launcher-saves-to[^"]*text-launcher/);
  });

  test('↵’s action is read with it', () => {
    const markup = footer({ savesTo: 'Saves to: Download Folder' });
    assert.equal(describedBy(markup, pill), 'Saves to: Download Folder');
  });

  test('a recipe’s row says its Results choice, as the core words it', () => {
    for (const line of [
      'Saves to the recipe’s folder',
      'Saves beside the originals',
      'Saves to: Download Folder',
    ]) {
      const markup = footer({ item: recipeRow, savesTo: line });
      assert.equal(describedBy(markup, pill), line);
    }
  });

  test('a mixed answer is said whole, beside what is known of what is held', () => {
    const line = 'Beside the originals; captures to the Download Folder';
    const markup = footer({ savesTo: line, details: '3 files · 48 MB' });
    // The note is announced; the line isn't, as it is read with ↵.
    assert.match(
      markup,
      /<span role="status"[^>]*>.*3 files · 48 MB.*<\/span><span[^>]*><span id/,
    );
    assert.doesNotMatch(
      /<span role="status"[^>]*>(.*?)<\/span><span/.exec(markup)?.[1] ?? '',
      /Beside/,
    );
    assert.equal(describedBy(markup, pill), line);
  });

  test('nothing is said while it isn’t known, nor for a row that doesn’t run', () => {
    for (const markup of [
      footer({ savesTo: null }),
      footer({ savesTo: undefined }),
      footer({
        item: heldRow('file-reveal', { actions: ['do'], does: undefined }),
      }),
    ]) {
      assert.doesNotMatch(markup, /launcher-saves-to/);
      assert.doesNotMatch(markup, /aria-describedby/);
    }
  });

  test('with no action to describe, there is no line', () => {
    const markup = footer({
      item: undefined,
      details: '1 file',
      savesTo: 'Saves beside the original',
    });
    assert.doesNotMatch(markup, /Saves beside/);
  });

  test('the note beside it gives way first, and the line keeps its whole width', () => {
    const markup = footer({
      savesTo: 'Saves to: Download Folder',
      details: '1 page · 706 bytes',
    });
    /** The classes of the element that opens just before `inner`. */
    const classesBefore = (inner: RegExp) => {
      const found = new RegExp(
        `<span[^>]*class="([^"]*)"[^>]*>(?=${inner.source})`,
      ).exec(markup);
      assert.ok(found, String(inner));
      return found[1].split(' ');
    };
    // The line's pill doesn't shrink; it is only ever as wide as the bar's
    // left part, where its own text is cut.
    const line = classesBefore(/<span id="[^"]+" title="Saves to/);
    assert.ok(line.includes('shrink-0'), line.join(' '));
    assert.ok(line.includes('max-w-full'), line.join(' '));
    // The note and its pill may shrink below their text, which is cut.
    const note = classesBefore(/<span class="truncate">1 page/);
    assert.ok(note.includes('min-w-0') && !note.includes('shrink-0'));
    const status = /<span role="status" class="([^"]*)"/.exec(markup)?.[1];
    assert.ok(status?.split(' ').includes('min-w-0'), status ?? 'no status');
    // A line too long for the bar leaves the note no room: its pill's own
    // padding mustn't then be drawn under the line's pill.
    assert.ok(status?.split(' ').includes('overflow-hidden'), status ?? '');
  });

  test('beside ⌘R’s long hint, the line is left out, never cut to nothing', () => {
    const whole = 'Saves to: Download Folder';
    const markup = footer({
      savesTo: whole,
      details: '1 page · 706 bytes',
      repeat: 'Repeat: Extract Text, Plain Text',
    });
    // The hint, which names the tool ⌘R repeats, is said whole.
    assert.match(
      markup,
      /<span class="truncate">1 page · 706 bytes · ⌘R Repeat: Extract Text, Plain Text<\/span>/,
    );
    // No pill is drawn for where the run will save: none to be cut to
    // "Downloa…" or to an empty box, and nothing a screen reader would
    // find as a tiny element of its own.
    assert.doesNotMatch(markup, /launcher-saves-to/);
    assert.doesNotMatch(markup, /sr-only/);
    assert.equal((markup.match(/rounded-launcher-pill-css/g) ?? []).length, 2);
    // ↵'s action is read with the whole line all the same, from words
    // that aren't drawn.
    assert.match(
      markup,
      /<span id="[^"]+" hidden="">Saves to: Download Folder<\/span>/,
    );
    assert.equal(describedBy(markup, pill), whole);
  });

  test('what ↵ does has a role and a name, so its description is heard', () => {
    // A description on an element with no role is never exposed: VoiceOver
    // would not say where the run saves, above all when the line is left
    // out beside ⌘R's hint and nothing else on the screen says it.
    const markup = footer({
      savesTo: 'Saves beside the original',
      repeat: 'Repeat: Compress Video',
    });
    const group = pill.exec(markup)?.[0] ?? '';
    assert.match(group, /role="group"/);
    const names = /aria-labelledby="([^"]+)"/.exec(group)?.[1].split(' ');
    assert.ok(names, group);
    const named = names.map(
      (id) =>
        new RegExp(`<(span|kbd)[^>]*id="${id}"[^>]*>([^<]*)</\\1>`).exec(
          markup,
        )?.[2],
    );
    assert.deepEqual(named, ['Compress', '↵']);
    assert.equal(describedBy(markup, pill), 'Saves beside the original');
    // Without a line to say, it is described by nothing.
    assert.doesNotMatch(
      pill.exec(footer({ savesTo: null }))?.[0] ?? '',
      /aria-describedby/,
    );
  });

  test('without ⌘R’s hint, or with a note in its place, the line is whole', () => {
    for (const markup of [
      footer({ savesTo: 'Saves to: Download Folder', details: '1 page' }),
      footer({
        savesTo: 'Saves to: Download Folder',
        toast: 'Copied',
        repeat: 'Repeat: Compress PDF',
      }),
    ]) {
      assert.match(
        markup,
        /<span id="[^"]+" title="Saves to: Download Folder" class="truncate launcher-saves-to">Saves to: Download Folder<\/span>/,
      );
      assert.doesNotMatch(markup, /sr-only/);
    }
  });
});

describe('where the line is said', () => {
  const line = 'Saves to: Download Folder';

  test('in the footer, beside a note or with nothing there', () => {
    assert.equal(
      savesLinePlace({ line, note: false, repeat: false }),
      'footer',
    );
    assert.equal(savesLinePlace({ line, note: true, repeat: false }), 'footer');
    // A note is drawn in the place of ⌘R's hint, and gives way to the line.
    assert.equal(savesLinePlace({ line, note: true, repeat: true }), 'footer');
  });

  test('on the row, while the footer shows ⌘R’s hint', () => {
    assert.equal(savesLinePlace({ line, note: false, repeat: true }), 'row');
  });

  test('nowhere with no line to say', () => {
    for (const none of [null, undefined, '']) {
      assert.equal(
        savesLinePlace({ line: none, note: false, repeat: true }),
        null,
      );
      assert.equal(
        savesLinePlace({ line: none, note: false, repeat: false }),
        null,
      );
    }
  });
});

describe('the line on the selected row', () => {
  const other = heldRow('mute-video', { title: 'Mute Video' });
  const rowsWith = (savesTo?: { row: string; line: string } | null) =>
    renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Do Now', items: [toolRow, other] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
        ...(savesTo !== undefined && { savesTo }),
      }),
    );
  /** One row's markup, by its item's id. */
  const rowOf = (markup: string, id: string) => {
    const from = markup.indexOf(`data-item="${id}"`);
    assert.ok(from >= 0, id);
    const next = markup.indexOf('data-item="', from + 1);
    return markup.slice(from, next === -1 ? undefined : next);
  };
  const line = 'Saves to: Download Folder';

  test('the row named says it whole, with its whole text as a tooltip', () => {
    const markup = rowsWith({ row: toolRow.id, line });
    const row = rowOf(markup, toolRow.id);
    assert.match(
      row,
      /<span data-saves-to="true" title="Saves to: Download Folder" class="[^"]*">Saves to: Download Folder<\/span>/,
    );
    // No other row says it.
    assert.doesNotMatch(rowOf(markup, other.id), /Saves to/);
    assert.equal((markup.match(/data-saves-to/g) ?? []).length, 1);
  });

  test('in the line’s own colour and size, cut before the row grows', () => {
    const row = rowOf(rowsWith({ row: toolRow.id, line }), toolRow.id);
    const classes = /data-saves-to="true"[^>]*class="([^"]*)"/
      .exec(row)?.[1]
      .split(' ');
    assert.ok(classes, row);
    assert.ok(classes.includes('launcher-saves-to'));
    assert.ok(classes.includes('truncate') && classes.includes('min-w-0'));
    assert.ok(!classes.some((name) => name.startsWith('text-launcher')));
    // It is pushed to the right, and the row's kind follows it there.
    assert.ok(classes.includes('ml-auto'));
    const kind = /<\/span><span class="([^"]*grid[^"]*)">/.exec(
      row.slice(row.indexOf('data-saves-to')),
    )?.[1];
    assert.ok(kind, row);
    assert.ok(!kind.split(' ').includes('ml-auto'), kind);
  });

  /** The markup inside the element with this id, to where it closes. */
  const insideOf = (markup: string, id: string) => {
    const at = markup.indexOf(` id="${id}"`);
    assert.ok(at >= 0, id);
    const start = markup.indexOf('>', at) + 1;
    let depth = 1;
    for (const found of markup
      .slice(start)
      .matchAll(/<(\/?)(?!img|path|circle|rect|line)[a-z]+[^>]*?(\/?)>/g)) {
      const [, close, selfClosed] = found;
      if (selfClosed) continue;
      depth += close ? -1 : 1;
      if (depth === 0) return markup.slice(start, start + found.index);
    }
    return assert.fail(`${id} is never closed`);
  };

  test('it is part of what the row shows, so it is read with the row', () => {
    const markup = rowsWith({ row: toolRow.id, line });
    const row = rowOf(markup, toolRow.id);
    const name = /aria-labelledby="([^"]+)"/.exec(row)?.[1];
    assert.ok(name, row);
    // Inside the element that names the row, after its title.
    const shown = insideOf(markup, name);
    assert.match(
      shown,
      /compress-video.*data-saves-to[^>]*>Saves to: Download Folder</,
    );
    // The other row's name says nothing of it.
    const otherName = /aria-labelledby="([^"]+)"/.exec(
      rowOf(markup, other.id),
    )?.[1];
    assert.ok(otherName);
    assert.doesNotMatch(insideOf(markup, otherName), /Saves to/);
  });

  test('nothing is said with no row named, or one that isn’t listed', () => {
    for (const markup of [
      rowsWith(),
      rowsWith(null),
      rowsWith({ row: 'held:h2:compress-video', line }),
    ]) {
      assert.doesNotMatch(markup, /data-saves-to/);
      assert.doesNotMatch(markup, /Saves to/);
    }
  });

  test('a row without it is drawn as it was', () => {
    assert.equal(
      rowOf(rowsWith({ row: toolRow.id, line }), other.id),
      rowOf(rowsWith(), other.id),
    );
  });
});
