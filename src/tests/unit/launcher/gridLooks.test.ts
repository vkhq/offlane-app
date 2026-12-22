// A grid's other looks: the switchboard's tiles, the heat map and rows
// with bars, with the pane at the right. Ports and Top are the core's, so
// these grids are made up here, as the core describes them; the looks are
// drawn to markup, as the page would draw them before any effect runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { moveInMap } from 'offlane-core/shared/launcher/heatMap';
import type {
  GridCell,
  GridKey,
  GridSection,
  GridView,
} from 'offlane-core/shared/launcher/views';
import {
  allCells,
  barWidth,
  cellKeys,
  cellLabel,
  drawnLook,
  HEAT_STEPS,
  heatStep,
  heatWords,
  mapLayout,
  sideWords,
  stateWords,
} from '../../../shared/launcher/gridLooks';
import { cellItem, gridKeyAction } from '../../../shared/launcher/gridView';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the grid is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { Cells, SidePane } =
  require('../../../renderer/launcher/views/GridView') as typeof import('../../../renderer/launcher/views/GridView');
const { GridFooter } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');

const OPEN: GridKey = { keys: ['↵'], action: 'open', label: 'Open' };
const COPY: GridKey = { keys: ['⌘', 'C'], action: 'copy-path', label: 'Copy' };

/** A port's tile, as Ports gives it. */
const port = (
  number: number,
  name: string,
  state: 'private' | 'network' | 'system',
  more: Partial<GridCell> = {},
): GridCell => ({
  id: `phrase:ports:p${number}`,
  title: `${name} on port ${number}`,
  glyph: String(number),
  tile: {
    heading: `:${number}`,
    name,
    note: state === 'system' ? 'Part of macOS' : '2 hours',
    state,
    stateText:
      state === 'network'
        ? 'Open to your network'
        : 'Only this Mac can reach it',
  },
  ...more,
});

const switchboard: GridView = {
  type: 'grid',
  title: 'Ports',
  columns: 3,
  look: 'tiles',
  detail: 'side',
  keys: [OPEN],
  sections: [
    {
      title: 'Your Servers',
      cells: [
        port(3000, 'node', 'private', {
          command: 'lsof -nP -iTCP:3000 -sTCP:LISTEN',
          keys: [OPEN, COPY],
          side: {
            title: 'What Started It',
            chain: [
              { name: 'Terminal' },
              { name: 'zsh' },
              { name: 'npm', end: true },
              { name: 'next' },
            ],
            text: 'npm restarts next if next alone is ended.',
          },
        }),
        port(5432, 'postgres', 'network'),
      ],
    },
    { title: 'macOS', cells: [port(5000, 'AirPlay Receiver', 'system')] },
  ],
};

/** An app's block, as Top gives it. */
const app = (name: string, weight: number, heat: number): GridCell => ({
  id: `phrase:top:${name.toLowerCase()}`,
  title: name,
  glyph: name[0],
  block: { weight, heat, lines: [name, `${Math.round(heat * 100)}%`] },
  bar: { share: heat, columns: [`${Math.round(heat * 100)}%`, `${weight} MB`] },
});

const top: GridView = {
  type: 'grid',
  title: 'Top',
  columns: 1,
  look: 'map',
  looks: { list: { look: 'bars', columns: 1 } },
  keys: [OPEN],
  sections: [
    {
      cells: [
        app('Chrome', 1900, 0.42),
        app('Code', 2400, 0.31),
        app('WindowServer', 600, 0.9),
        app('Mail', 300, 0),
      ],
    },
  ],
};

const draw = (
  view: GridView,
  look: GridView['look'],
  columns: number,
  more: Partial<Parameters<typeof Cells>[0]> = {},
) =>
  renderToStaticMarkup(
    createElement(Cells, {
      title: view.title,
      sections: view.sections,
      columns,
      look,
      selectedId: null,
      onSelect: () => {},
      onRun: () => {},
      ...more,
    }),
  );

const cellTags = (markup: string) =>
  [...markup.matchAll(/<div[^>]*role="gridcell"[^>]*>/g)].map(([tag]) => tag);

describe('which look a grid is drawn in', () => {
  test('the core’s look for the filter’s choice, with its columns', () => {
    const cells = allCells(top.sections);
    assert.deepEqual(drawnLook(top, cells), { look: 'map', columns: 1 });
    assert.deepEqual(drawnLook(top, cells, 'list'), {
      look: 'bars',
      columns: 1,
    });
    assert.deepEqual(drawnLook(switchboard, allCells(switchboard.sections)), {
      look: 'tiles',
      columns: 3,
    });
    // As today, without one.
    assert.deepEqual(drawnLook({ columns: 8 }, []), {
      look: 'cells',
      columns: 8,
    });
  });

  test('a look the page doesn’t know, or a map with nothing to draw, is cells', () => {
    const newer = { columns: 4, look: 'globe' as GridView['look'] };
    assert.deepEqual(drawnLook(newer, []), { look: 'cells', columns: 4 });
    const weightless = [
      { id: 'a' },
      { id: 'b', block: { weight: 0, heat: 1, lines: [] } },
    ];
    assert.deepEqual(drawnLook({ columns: 3, look: 'map' }, weightless), {
      look: 'cells',
      columns: 3,
    });
  });

  test('bars are one across, and columns stay what the panel holds', () => {
    assert.equal(drawnLook({ columns: 5, look: 'bars' }, []).columns, 1);
    assert.equal(drawnLook({ columns: 99, look: 'tiles' }, []).columns, 12);
  });
});

describe('a cell’s keys', () => {
  test('are its own where it has them, else the view’s', () => {
    const [own, plain] = switchboard.sections[0].cells;
    assert.deepEqual(cellKeys(own, switchboard.keys), [OPEN, COPY]);
    assert.deepEqual(cellKeys(plain, switchboard.keys), [OPEN]);
    assert.deepEqual(cellKeys(undefined, switchboard.keys), [OPEN]);
    // ⌘C does the cell's own action only where the cell has it.
    const press = {
      key: 'c',
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    };
    assert.equal(
      gridKeyAction(press, cellKeys(own, switchboard.keys)),
      'copy-path',
    );
    assert.equal(gridKeyAction(press, cellKeys(plain, switchboard.keys)), null);
    assert.deepEqual(cellItem(own, cellKeys(own, switchboard.keys)).actions, [
      'open',
      'copy-path',
    ]);
  });
});

describe('what a cell is read aloud as', () => {
  test('a tile: its port, name, note and what its dot means, in words', () => {
    const [node, ,] = switchboard.sections[0].cells;
    assert.equal(
      cellLabel(node, 'tiles'),
      ':3000, node, 2 hours, Only this Mac can reach it',
    );
    // The same cell drawn as cells is read by its name.
    assert.equal(cellLabel(node, 'cells'), 'node on port 3000');
  });

  test('a dot without words of its own says what its state means', () => {
    const tile = {
      heading: ':1',
      name: 'x',
      note: '',
      state: 'network' as const,
      stateText: ' ',
    };
    assert.equal(stateWords(tile), 'Open to your network');
  });

  test('a block says how busy it is, so colour is never the only sign', () => {
    const [chrome] = top.sections[0].cells;
    assert.equal(cellLabel(chrome, 'map'), 'Chrome, 42%, Busy');
    assert.equal(cellLabel(chrome, 'bars'), 'Chrome, 42%, 1900 MB');
  });

  test('a cell asked for once says so first', () => {
    const asked = {
      ...switchboard.sections[0].cells[1],
      asks: 'Press again to end postgres',
    };
    assert.match(
      cellLabel(asked, 'tiles'),
      /^Press again to end postgres\. :5432/,
    );
  });

  test('the pane’s chain is said with the cell, and where ending it works', () => {
    assert.equal(
      sideWords(switchboard.sections[0].cells[0].side),
      'Terminal → zsh → npm → next. Ending npm stops it for good. npm restarts next if next alone is ended.',
    );
    assert.equal(sideWords(undefined), undefined);
  });
});

describe('a heat map', () => {
  test('heat is drawn in steps, from none to all, whatever is sent', () => {
    assert.equal(heatStep(0), 0);
    assert.equal(heatStep(1), HEAT_STEPS - 1);
    assert.equal(heatStep(0.5), 3);
    assert.equal(heatStep(7), HEAT_STEPS - 1);
    assert.equal(heatStep(-1), 0);
    assert.equal(heatStep(Number.NaN), 0);
    assert.deepEqual([0, 0.5, 1].map(heatWords), [
      'Quiet',
      'Busy',
      'Very busy',
    ]);
  });

  test('is laid out by the core in the map’s size, and moved in as it lies on screen', () => {
    const layout = mapLayout(top.sections, 600, 300);
    assert.equal(layout.length, 4);
    // The heaviest first, every block inside the map.
    assert.equal(layout[0].id, 'phrase:top:code');
    for (const block of layout) {
      assert.ok(block.x >= 0 && block.y >= 0);
      assert.ok(block.x + block.width <= 600 + 1e-6);
      assert.ok(block.y + block.height <= 300 + 1e-6);
    }
    // From the largest, → goes to what is beside it on screen.
    const right = moveInMap(layout, 'phrase:top:code', 'right');
    assert.notEqual(right, 'phrase:top:code');
    assert.equal(moveInMap(layout, null, 'first'), 'phrase:top:code');
  });

  test('draws each block where the core put it, with its lines and how hot it is', () => {
    const layout = mapLayout(top.sections, 600, 300);
    const markup = draw(top, 'map', 1, {
      layout,
      selectedId: 'phrase:top:windowserver',
    });
    assert.equal(markup.match(/<foreignObject/g)?.length, 4);
    assert.match(markup, /viewBox="0 0 600 300"/);
    // WindowServer is the hottest, and selected; Mail is cool.
    assert.match(
      markup,
      /aria-selected="true" aria-label="WindowServer, 90%, Very busy"[^>]*bg-launcher-heat-5[^"]*ring-launcher-ink/,
    );
    assert.match(markup, /aria-label="Mail, 0%, Quiet"[^>]*bg-launcher-heat-0/);
    const tags = cellTags(markup);
    assert.equal(tags.length, 4);
    // One row of the grid, as the arrows move by what is beside a block.
    assert.equal(markup.match(/role="row"/g)?.length, 1);
  });

  test('before it is measured, the map is there with no blocks yet', () => {
    const markup = draw(top, 'map', 1, { layout: [] });
    assert.match(markup, /h-launcher-map/);
    assert.doesNotMatch(markup, /foreignObject/);
  });
});

describe('rows with bars', () => {
  test('draw each share behind its row, and its figures at the right', () => {
    const markup = draw(top, 'bars', 1);
    assert.equal(cellTags(markup).length, 4);
    assert.match(
      markup,
      /<rect width="42%" height="100%" class="fill-launcher-meter"/,
    );
    assert.match(markup, />1900 MB<\/span>/);
    assert.equal(barWidth(1.5), '100%');
    assert.equal(barWidth(-2), '0%');
    assert.equal(barWidth(Number.NaN), '0%');
  });
});

describe('the switchboard', () => {
  test('draws tiles three across, with the port large and a dot that says itself', () => {
    const markup = draw(switchboard, 'tiles', 3, {
      selectedId: 'phrase:ports:p3000',
      side: true,
    });
    const tags = cellTags(markup);
    assert.equal(tags.length, 3);
    assert.match(markup, />:3000<\/span>/);
    assert.match(markup, /bg-launcher-state-private/);
    assert.match(markup, /bg-launcher-state-network/);
    assert.match(markup, /bg-launcher-state-system/);
    // The dot's meaning is in the tooltip as well as read aloud.
    assert.match(
      tags[1],
      /title="postgres on port 5432 · Open to your network"/,
    );
    // The pane's words are read with the cell selected, and only with it.
    assert.match(tags[0], /aria-description="Terminal → zsh → npm → next\./);
    assert.doesNotMatch(tags[1], /aria-description/);
    // Each section starts a row of its own.
    assert.equal(markup.match(/role="row"/g)?.length, 2);
  });

  test('a tile asked for once is drawn as a warning, saying what comes next', () => {
    const asked: GridSection[] = [
      {
        cells: [
          port(3000, 'node', 'private', { asks: 'Press again to end node' }),
        ],
      },
    ];
    const markup = draw({ ...switchboard, sections: asked }, 'tiles', 3);
    assert.match(markup, /bg-launcher-asks[^"]*ring-launcher-danger/);
    assert.match(markup, />Press again to end node<\/span>/);
  });

  test('a face that doesn’t know tiles draws each cell’s glyph', () => {
    const markup = draw(switchboard, 'cells', 3);
    assert.match(markup, />3000<\/span>/);
    assert.doesNotMatch(markup, /launcher-tiles/);
  });

  test('a cell’s character is drawn at its own size, which no colour shares a name with', () => {
    const markup = draw(switchboard, 'cells', 3);
    const [, classes] = /<span[^>]*class="([^"]*)"[^>]*>3000<\/span>/.exec(
      markup,
    )!;
    assert.ok(classes.split(' ').includes('text-launcher-cell-glyph'), classes);
    const css = readFileSync(
      path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
      'utf8',
    );
    assert.match(css, /--text-launcher-cell-glyph: 28px;/);
    // A colour of the same name would be what the class means instead, and
    // the character would be drawn at the size of the text around it.
    assert.doesNotMatch(css, /--color-launcher-cell-glyph:/);
    // The rows' pictures keep their white, and no size takes its name.
    assert.match(css, /--color-launcher-glyph: #ffffff;/);
    assert.doesNotMatch(css, /--text-launcher-glyph:/);
  });

  test('the pane shows the chain, marking where ending it works in words too', () => {
    const markup = renderToStaticMarkup(
      createElement(SidePane, { cell: switchboard.sections[0].cells[0] }),
    );
    assert.match(markup, /What Started It/);
    assert.equal(markup.match(/<li/g)?.length, 4);
    assert.match(
      markup,
      /bg-launcher-state-end[^>]*><\/span><span[^>]*>npm<\/span><span[^>]*>Ends It<\/span>/,
    );
    // Empty for a cell with no chain.
    assert.doesNotMatch(
      renderToStaticMarkup(createElement(SidePane, { cell: undefined })),
      /<li/,
    );
  });

  test('the footer shows the cell’s terminal command and its own keys', () => {
    const cell = switchboard.sections[0].cells[0];
    const markup = renderToStaticMarkup(
      createElement(GridFooter, {
        cell: cell.title,
        keys: cellKeys(cell, switchboard.keys),
        toast: null,
        command: cell.command,
      }),
    );
    assert.match(markup, /<code[^>]*>lsof -nP -iTCP:3000 -sTCP:LISTEN<\/code>/);
    assert.match(markup, />Copy<\/span>/);
    // Without one, the cell's name, as before.
    const plain = renderToStaticMarkup(
      createElement(GridFooter, {
        cell: 'postgres',
        keys: [OPEN],
        toast: null,
      }),
    );
    assert.match(plain, />postgres<\/span>/);
    assert.doesNotMatch(plain, /<code/);
  });
});
