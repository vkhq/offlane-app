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
  toolFirstSavesAsk,
} from '../../../shared/launcher/heldSavesTo';
import { describedBy } from '../describedBy';
import { readFileSync } from 'node:fs';
import path from 'node:path';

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

/** A file found, and one Offlane made, as listed for a tool picked first. */
const found: LauncherItem = {
  id: 'file:/Users/a/Movies/clip.mov',
  source: 'file',
  title: 'clip.mov',
  subtitle: '~/Movies',
  kind: 'video',
  actions: ['open', 'reveal'],
};
const made: LauncherItem = {
  ...found,
  id: 'output:12',
  source: 'output',
  title: 'clip-small.mp4',
};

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

describe('which files listed for a tool picked first say where its run will save', () => {
  test('a file found, or one Offlane made, that the tool takes', () => {
    assert.deepEqual(toolFirstSavesAsk(found, 'compress-video', true), {
      tool: 'compress-video',
      file: found.id,
    });
    assert.deepEqual(toolFirstSavesAsk(made, 'compress-video', true, []), {
      tool: 'compress-video',
      file: made.id,
    });
  });

  test('the selected file when it is the one chosen, as ↵ takes what is chosen', () => {
    assert.deepEqual(
      toolFirstSavesAsk(found, 'compress-video', true, [found]),
      {
        tool: 'compress-video',
        file: found.id,
      },
    );
    // Another file is chosen, or several: ↵ isn't for this row alone.
    assert.equal(
      toolFirstSavesAsk(found, 'compress-video', true, [made]),
      null,
    );
    assert.equal(
      toolFirstSavesAsk(found, 'compress-video', true, [found, made]),
      null,
    );
  });

  test('no other row, and no file the tool doesn’t take', () => {
    assert.equal(toolFirstSavesAsk(undefined, 'compress-video', true), null);
    assert.equal(toolFirstSavesAsk(found, 'compress-video', false), null);
    for (const item of [
      { ...found, folder: true },
      // What a run made lately is held as a run, not asked about.
      { ...found, id: 'run:3', source: 'run', actions: ['open', 'hold'] },
      { ...found, id: 'tool:compress-video', source: 'tool' },
      toolRow,
      // Its id isn't a listed file's.
      { ...found, id: 'app:Finder' },
      { ...found, id: `file:/${'a'.repeat(1100)}` },
    ] as LauncherItem[]) {
      assert.equal(
        toolFirstSavesAsk(item, 'compress-video', true),
        null,
        JSON.stringify(item).slice(0, 200),
      );
    }
    // Nor for what isn't a tool's id.
    assert.equal(toolFirstSavesAsk(found, 'Compress Video', true), null);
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

  test('an answer for a file under a tool is for that file and that tool only', () => {
    const forFile = {
      ask: { tool: 'compress-video', file: found.id },
      line,
    };
    assert.equal(
      shownLine(forFile, toolFirstSavesAsk(found, 'compress-video', true)),
      line,
    );
    assert.equal(
      shownLine(forFile, { tool: 'compress-video', file: made.id }),
      null,
    );
    assert.equal(
      shownLine(forFile, { tool: 'mute-video', file: found.id }),
      null,
    );
    // Nor for a held row, nor a held row's for it.
    assert.equal(shownLine(forFile, { row: toolRow.id }), null);
    assert.equal(
      shownLine(answer, { tool: 'compress-video', file: found.id }),
      null,
    );
  });

  test('nothing for no row, or once forgotten', () => {
    assert.equal(shownLine(answer, null), null);
    assert.equal(shownLine(null, { row: toolRow.id }), null);
  });
});

describe('what the page may ask', () => {
  test('a held row that runs, and plainly whether it is for ⌘K’s choice', () => {
    assert.deepEqual(heldSavesParams({ row: toolRow.id, elsewhere: false }), {
      row: toolRow.id,
    });
    assert.deepEqual(heldSavesParams({ row: toolRow.id }), {
      row: toolRow.id,
    });
    assert.deepEqual(heldSavesParams({ row: recipeRow.id, elsewhere: true }), {
      row: recipeRow.id,
      elsewhere: true,
    });
  });

  test('a tool and the row of a file listed for it, and nothing sent with them', () => {
    assert.deepEqual(
      heldSavesParams({ tool: 'compress-video', file: found.id }),
      { tool: 'compress-video', file: found.id },
    );
    assert.deepEqual(
      heldSavesParams({
        tool: 'compress-images',
        file: 'output:12',
        elsewhere: true,
        more: '/Users/a',
      }),
      { tool: 'compress-images', file: 'output:12', elsewhere: true },
    );
  });

  test('never both forms, nor half of the second', () => {
    for (const ask of [
      { row: toolRow.id, tool: 'compress-video', file: found.id },
      { row: toolRow.id, tool: 'compress-video' },
      { row: toolRow.id, file: found.id },
      { tool: 'compress-video' },
      { file: found.id },
      {},
      null,
      [],
      'compress-video',
      // Not a tool's id.
      { tool: 'Compress Video', file: found.id },
      { tool: '', file: found.id },
      { tool: 'a/b', file: found.id },
      { tool: `a${'-a'.repeat(60)}`, file: found.id },
      { tool: 7, file: found.id },
      // Not a listed file's row.
      { tool: 'compress-video', file: '/Users/a/clip.mov' },
      { tool: 'compress-video', file: 'file:' },
      { tool: 'compress-video', file: 'run:3' },
      { tool: 'compress-video', file: toolRow.id },
      { tool: 'compress-video', file: `file:/${'a'.repeat(1100)}` },
      { tool: 'compress-video', file: 7 },
      { tool: 'compress-video', file: found.id, elsewhere: 1 },
    ] as unknown[]) {
      assert.throws(
        () => heldSavesParams(ask),
        /Invalid request/,
        JSON.stringify(ask),
      );
    }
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
        () => heldSavesParams({ row, elsewhere }),
        /Invalid request/,
        JSON.stringify([row, elsewhere]),
      );
    }
  });
});

// The line is on the selected row; the footer draws it only while the ⌘K
// panel lies over the rows, and holds the words ↵ is described by always.
describe('the footer’s line', () => {
  const footer = (props: Partial<Parameters<typeof Footer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Footer, { item: toolRow, toast: null, ...props }),
    );
  /** The element that says what ↵ does. */
  const pill =
    /<span role="group"[^>]*>(?=<span[^>]*>(?:Compress|Run)<\/span><kbd)/;

  test('with the ⌘K panel open, a tool’s row says where it saves, cut short with its whole text as a tooltip', () => {
    const markup = footer({
      savesTo: 'Saves beside the original',
      panel: true,
    });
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

  describe('for a file listed under a tool picked first', () => {
    /** The element that says what ↵ does with the file. */
    const forToolPill =
      /<span role="group"[^>]*>(?=<span[^>]*>Compress<\/span><kbd)/;
    const line = 'Saves to: Download Folder';

    test('↵’s action is named by its words and its key, and read with the line', () => {
      const markup = footer({
        item: found,
        forTool: 'Compress',
        savesTo: line,
      });
      assert.equal(describedBy(markup, forToolPill), line);
      const ids = /aria-labelledby="([^"]*)"/
        .exec(forToolPill.exec(markup)?.[0] ?? '')?.[1]
        .split(' ');
      assert.equal(ids?.length, 2);
      for (const id of ids ?? [])
        assert.match(markup, new RegExp(`id="${id}"`));
      // The row shows the line: here it is only the words ↵ is read with.
      assert.doesNotMatch(markup, /launcher-saves-to/);
      assert.match(
        markup,
        new RegExp(`<span id="[^"]+" hidden="">${line}</span>`),
      );
    });

    test('drawn in the footer only while the ⌘K panel lies over the rows', () => {
      const markup = footer({
        item: found,
        forTool: 'Compress',
        savesTo: line,
        panel: true,
      });
      assert.equal(
        (markup.match(/Saves to: Download Folder<\/span>/g) ?? []).length,
        1,
      );
      assert.match(markup, /class="truncate launcher-saves-to"/);
      assert.equal(describedBy(markup, forToolPill), line);
    });

    test('with no line, ↵ is described by nothing', () => {
      const markup = footer({ item: found, forTool: 'Choose', savesTo: null });
      assert.doesNotMatch(markup, /aria-describedby/);
      assert.doesNotMatch(markup, /Saves/);
    });

    test('with several files chosen, nothing is said of one', () => {
      const markup = footer({
        item: found,
        forTool: 'Compress',
        savesTo: line,
        ticked: 2,
      });
      assert.doesNotMatch(markup, /Saves to/);
    });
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
    const markup = footer({
      savesTo: line,
      details: '3 files · 48 MB',
      panel: true,
    });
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
      panel: true,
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

  test('beside ⌘R’s long hint, the line is left to the row, never cut to nothing', () => {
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

  test('with the ⌘K panel open, the line takes the place of ⌘R’s hint', () => {
    const whole = 'Saves beside the original';
    const markup = footer({
      savesTo: whole,
      details: '1 page · 706 bytes',
      repeat: 'Repeat: Extract Text, Plain Text',
      panel: true,
    });
    // The line is drawn, whole in its tooltip, and the hint is not.
    assert.match(
      markup,
      /<span id="[^"]+" title="Saves beside the original" class="truncate launcher-saves-to">Saves beside the original<\/span>/,
    );
    assert.doesNotMatch(markup, /⌘R|Repeat:/);
    // What is known of what is held stays beside it.
    assert.match(markup, /<span class="truncate">1 page · 706 bytes<\/span>/);
    assert.equal(describedBy(markup, pill), whole);
    // Once, with its tooltip: never also as words that aren't drawn.
    assert.equal((markup.match(/Saves beside the original/g) ?? []).length, 2);
    assert.doesNotMatch(markup, /hidden=""/);
    // With no line to say, the panel leaves the hint where it was.
    assert.match(
      footer({ repeat: 'Repeat: Compress PDF', panel: true }),
      /⌘R Repeat: Compress PDF/,
    );
  });

  test('beside a note drawn whole, it isn’t drawn, and ↵ is still read with it', () => {
    const whole = 'Saves to: Download Folder';
    const reason = 'Word needs text to work with: run Extract Text first.';
    for (const repeat of [undefined, 'Repeat: Compress PDF']) {
      const markup = footer({
        savesTo: whole,
        toast: reason,
        whole: true,
        repeat,
      });
      // The note keeps its side: no pill for the line beside it.
      assert.doesNotMatch(markup, /launcher-saves-to/);
      assert.match(markup, /whitespace-normal[^>]*>Word needs text/);
      // The row says it meanwhile; ↵'s description is here all the same.
      assert.match(
        markup,
        /<span id="[^"]+" hidden="">Saves to: Download Folder<\/span>/,
      );
      assert.equal(describedBy(markup, pill), whole);
    }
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

  test('the line is never drawn here while the row says it, whatever is at the left', () => {
    // It was drawn here for a kind with nothing for ⌘R to repeat, and
    // during any short note, so it moved from the row and back.
    const whole = 'Saves to: Download Folder';
    for (const markup of [
      footer({ savesTo: whole }),
      footer({ savesTo: whole, details: '1 page' }),
      footer({ savesTo: whole, toast: 'Copied' }),
      footer({
        savesTo: whole,
        toast: 'Copied',
        repeat: 'Repeat: Compress PDF',
      }),
    ]) {
      assert.doesNotMatch(markup, /launcher-saves-to/);
      assert.doesNotMatch(markup, /sr-only/);
      // Only as the words ↵'s action is described by, which aren't drawn.
      assert.equal(
        (markup.match(/Saves to: Download Folder/g) ?? []).length,
        1,
      );
      assert.match(
        markup,
        /<span id="[^"]+" hidden="">Saves to: Download Folder<\/span>/,
      );
      assert.equal(describedBy(markup, pill), whole);
    }
  });

  test('with the ⌘K panel open, it is drawn beside a short note, which gives way', () => {
    const markup = footer({
      savesTo: 'Saves to: Download Folder',
      toast: 'Copied',
      repeat: 'Repeat: Compress PDF',
      panel: true,
    });
    assert.match(
      markup,
      /<span id="[^"]+" title="Saves to: Download Folder" class="truncate launcher-saves-to">Saves to: Download Folder<\/span>/,
    );
    assert.doesNotMatch(markup, /hidden=""/);
  });
});

describe('where the line is said', () => {
  const line = 'Saves to: Download Folder';

  test('on the row, whatever the footer shows', () => {
    // With ⌘R's hint, with nothing for ⌘R to repeat, and during a note:
    // none of these is asked about any more, so none can move the line.
    assert.equal(savesLinePlace({ line }), 'row');
    assert.equal(savesLinePlace({ line, whole: false, panel: false }), 'row');
  });

  test('in the footer only while the ⌘K panel lies over the rows', () => {
    assert.equal(savesLinePlace({ line, panel: true }), 'footer');
  });

  test('on the row during a note drawn whole, which keeps the footer’s side', () => {
    assert.equal(savesLinePlace({ line, whole: true }), 'row');
    // Even with the panel open: the footer has nowhere to put it.
    assert.equal(savesLinePlace({ line, whole: true, panel: true }), 'row');
  });

  test('always one place for a line, never two or none', () => {
    for (const whole of [false, true]) {
      for (const panel of [false, true]) {
        const place = savesLinePlace({ line, whole, panel });
        assert.ok(place === 'row' || place === 'footer');
      }
    }
  });

  test('nowhere with no line to say', () => {
    for (const none of [null, undefined, '']) {
      assert.equal(savesLinePlace({ line: none }), null);
      assert.equal(savesLinePlace({ line: none, panel: true }), null);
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
    const kind = /<span class="([^"]*\bgrid\b[^"]*)">/.exec(
      row.slice(row.indexOf('data-saves-to')),
    )?.[1];
    assert.ok(kind, row);
    assert.ok(!kind.split(' ').includes('ml-auto'), kind);
  });

  // Measured in the page's own engine with these same rows: the title and
  // the note's start are to the hundredth of a point where they are
  // without the line, and the row's kind and height too.
  describe('beside a long note', () => {
    const title = 'Pictures for the Web';
    const steps = 'Resize Images, then Compress Images, then Remove Metadata';
    const recipe = heldRow(`recipe-${recipeId}`, { title, subtitle: steps });
    const drawn = (savesTo: { row: string; line: string } | null) =>
      renderToStaticMarkup(
        createElement(ResultList, {
          sections: [{ heading: 'Do Now', items: [recipe, other] }],
          selected: 0,
          onSelect: () => {},
          onRun: () => {},
          savesTo,
        }),
      );
    const plain = rowOf(drawn(null), recipe.id);
    const withLine = rowOf(drawn({ row: recipe.id, line }), recipe.id);
    /** The title's element, whole. */
    const titleOf = (row: string) =>
      /<span id="[^"]*" class="[^"]*">Pictures for the Web<\/span>/.exec(
        row,
      )?.[0];
    /** The classes of the element that opens just before `inner`. */
    const classesBefore = (row: string, inner: RegExp) => {
      const found = new RegExp(
        `<span[^>]*class="([^"]*)"[^>]*>(?=${inner.source})`,
      ).exec(row);
      assert.ok(found, String(inner));
      return found[1].split(' ');
    };

    test('the title is whole, drawn just as it is without the line', () => {
      assert.equal(title.length, 20);
      assert.equal(steps.length, 57);
      assert.ok(titleOf(plain));
      assert.equal(titleOf(withLine), titleOf(plain));
      // Nothing between the title and the note that could move the note.
      assert.match(
        withLine,
        /Pictures for the Web<\/span><span class="[^"]*"><span aria-hidden="true"/,
      );
      assert.match(
        plain,
        /Pictures for the Web<\/span><span class="[^"]*">Resize/,
      );
    });

    test('the note’s place is kept at the note’s own width, and reaches the kind', () => {
      // A copy of the note that isn't drawn or read gives the width.
      const copy = classesBefore(
        withLine,
        /Resize Images[^<]*<\/span><span class="absolute/,
      );
      assert.ok(copy.includes('invisible'), copy.join(' '));
      assert.ok(copy.includes('whitespace-nowrap'), copy.join(' '));
      assert.match(
        withLine,
        /<span aria-hidden="true" class="invisible[^"]*">Resize/,
      );
      // Its place never gives way, as the note never did, and grows to
      // the row's kind, which so stays where it was.
      const place = classesBefore(
        withLine,
        /<span aria-hidden="true" class="invisible/,
      );
      for (const name of ['relative', 'flex', 'grow', 'shrink-0']) {
        assert.ok(place.includes(name), `${name} in ${place.join(' ')}`);
      }
      const kindOf = (row: string) =>
        /<span class="([^"]*\bgrid\b[^"]*)">/.exec(
          row.slice(row.indexOf('Resize')),
        )?.[1];
      assert.ok(kindOf(plain)?.split(' ').includes('ml-auto'));
      assert.ok(kindOf(withLine)?.split(' ').includes('shrink-0'));
    });

    test('the note gives way first, whole under the pointer, then the line', () => {
      const note = new RegExp(
        `<span title="${steps}" class="([^"]*)">${steps}</span>`,
      )
        .exec(withLine)?.[1]
        .split(' ');
      assert.ok(note, withLine);
      assert.ok(note.includes('truncate'));
      assert.ok(note.includes('launcher-gives-way-first'));
      assert.ok(!note.includes('shrink-0'));
      // The note, its tooltip, and the copy that isn't drawn: no more.
      assert.equal(withLine.split(steps).length - 1, 3);
      const css = readFileSync(
        path.join(
          import.meta.dirname,
          '../../../renderer/launcher/launcher.css',
        ),
        'utf8',
      );
      const rule =
        /@utility launcher-gives-way-first \{\s*min-width: 0;\s*flex-shrink: (\d+);\s*\}/.exec(
          css,
        );
      assert.ok(rule, 'the utility is defined');
      // So far ahead of the line's own share that the line loses no
      // letter until the note is gone.
      assert.ok(Number(rule[1]) >= 10000);
      const lineClasses = classesBefore(withLine, /Saves to: Download Folder/);
      assert.ok(
        lineClasses.includes('min-w-0') && lineClasses.includes('truncate'),
      );
      assert.ok(!lineClasses.includes('launcher-gives-way-first'));
    });

    test('the row keeps its height, and a row without the line is as it was', () => {
      const rowClasses = (row: string) =>
        /class="([^"]*h-launcher-row[^"]*)"/.exec(row)?.[1];
      assert.ok(rowClasses(withLine));
      assert.equal(
        rowClasses(withLine)?.replace('bg-launcher-active', ''),
        rowClasses(plain)?.replace('bg-launcher-active', ''),
      );
      assert.doesNotMatch(plain, /invisible|launcher-gives-way-first/);
    });

    test('a row with no note says the line at its right all the same', () => {
      const row = rowOf(rowsWith({ row: toolRow.id, line }), toolRow.id);
      assert.doesNotMatch(row, /invisible|launcher-gives-way-first/);
      assert.match(row, /class="relative flex grow self-stretch shrink-0"/);
    });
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

describe('the line on a file listed for a tool picked first', () => {
  const line = 'Saves beside the original';
  const filesWith = (savesTo?: { row: string; line: string }) =>
    renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Which file?', items: [found, made] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
        ...(savesTo && { savesTo }),
      }),
    );
  const rowOf = (markup: string, id: string) => {
    const from = markup.indexOf(`data-item="${id}"`);
    assert.ok(from >= 0, id);
    const next = markup.indexOf('data-item="', from + 1);
    return markup.slice(from, next === -1 ? undefined : next);
  };

  test('its row says it once, after its name and its folder, and no other row does', () => {
    const markup = filesWith({ row: found.id, line });
    const row = rowOf(markup, found.id);
    assert.match(
      row,
      /clip\.mov.*~\/Movies.*<span data-saves-to="true" title="Saves beside the original" class="[^"]*">Saves beside the original<\/span>/,
    );
    assert.equal((markup.match(/data-saves-to/g) ?? []).length, 1);
    assert.doesNotMatch(rowOf(markup, made.id), /Saves/);
  });

  test('its name keeps its place, and its folder gives way to the line', () => {
    const row = rowOf(filesWith({ row: found.id, line }), found.id);
    const plain = rowOf(filesWith(), found.id);
    const title = (html: string) =>
      /<span id="[^"]*" class="([^"]*)">(?:<[^>]*>)*clip\.mov/.exec(html)?.[1];
    assert.ok(title(row));
    assert.equal(title(row), title(plain));
    assert.match(
      row,
      /<span title="~\/Movies" class="[^"]*launcher-gives-way-first[^"]*">/,
    );
  });
});
