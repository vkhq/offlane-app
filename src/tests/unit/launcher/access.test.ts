// What VoiceOver is told about the launcher's list, its ⌘K menu and its
// forms, and what the menu's keys do. The parts are drawn to markup, as the
// page would draw them before any effect runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { menuKey, typeSelect } from '../../../shared/launcher/menuKeys';
import { DEFAULT_MOVE_KEYS } from 'offlane-core/shared/launcher/moveKeys';
import { NO_TICKS, type Ticks } from '../../../shared/launcher/multiSelect';
import type { ActionDescriptor } from 'offlane-core/shared/launcher/types';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// none of these parts needs a tool: they are drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { ActionPanel } =
  require('../../../renderer/launcher/ActionPanel') as typeof import('../../../renderer/launcher/ActionPanel');
const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');
const { footerTitle } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');
const { FormView } =
  require('../../../renderer/launcher/views/FormView') as typeof import('../../../renderer/launcher/views/FormView');

type Props = Record<string, string>;
interface Tag {
  name: string;
  props: Props;
}

/** Every opening tag in some markup, with its attributes. */
function tagsOf(html: string): Tag[] {
  return [...html.matchAll(/<([a-z]+)((?:\s[^>]*?)?)\/?>/g)].map(
    ([, name, rest]) => ({
      name,
      props: Object.fromEntries(
        [...rest.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)].map(
          ([, key, value]) => [key, value ?? ''],
        ),
      ),
    }),
  );
}

/** The text inside the element with this id, as a name taken from it reads
 *  it: whole, even where it is hidden, each element's text apart. */
function textOf(html: string, id: string): string {
  const at = html.indexOf(` id="${id}"`);
  assert.ok(at >= 0, `an element with the id ${id}`);
  const start = html.indexOf('>', at) + 1;
  let depth = 1;
  for (const found of html
    .slice(start)
    .matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>/g)) {
    const [, close, name, selfClosed] = found;
    if (selfClosed || VOID.has(name)) continue;
    depth += close ? -1 : 1;
    if (depth === 0) {
      // Each part of a row is a node of its own, read apart from the next.
      return html
        .slice(start, start + found.index)
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
  }
  assert.fail(`the element with the id ${id} is never closed`);
}

/** A row's name, as accessibility puts it together from the elements its
 *  aria-labelledby names, in their order: each by its own aria-label, or
 *  else by the text inside it. */
const nameOf = (html: string, tag: Tag) =>
  tag.props['aria-labelledby']
    .split(' ')
    .map((id) => {
      const named = tagsOf(html).find(({ props }) => props.id === id);
      return named?.props['aria-label'] ?? textOf(html, id);
    })
    .join(' ');

const withRole = (tags: Tag[], role: string) =>
  tags.filter(({ props }) => props.role === role);
const ids = (tags: Tag[]) => new Set(tags.map(({ props }) => props.id));

/** Elements that are never closed. */
const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link']);

/**
 * For each element with the inner role, the roles of the elements between it
 * and the nearest element with the outer role around it ("" where one has
 * none), from the outside in.
 */
function rolesBetween(html: string, outer: string, inner: string): string[][] {
  const open: string[] = [];
  const found: string[][] = [];
  for (const [, close, name, rest, selfClosed] of html.matchAll(
    /<(\/?)([a-z]+)((?:\s[^>]*?)?)(\/?)>/g,
  )) {
    if (close) {
      open.pop();
      continue;
    }
    const role = /\srole="([^"]*)"/.exec(rest)?.[1] ?? '';
    if (role === inner) {
      const from = open.lastIndexOf(outer);
      assert.ok(from >= 0, `a ${inner} outside any ${outer}`);
      found.push(open.slice(from + 1));
    }
    if (!selfClosed && !VOID.has(name)) open.push(role);
  }
  return found;
}

describe('the ⌘K menu', () => {
  const actions = [
    { id: 'open', title: 'Open', group: 'main', shortcut: '↵' },
    { id: 'reveal', title: 'Show in Finder', group: 'file', shortcut: '⌘⇧F' },
    { id: 'trash', title: 'Move to Trash', group: 'danger', destructive: true },
  ];
  const tags = tagsOf(
    renderToStaticMarkup(
      createElement(ActionPanel, {
        title: 'Report.pdf',
        moveKeys: DEFAULT_MOVE_KEYS,
        actions: actions as never,
        confirming: null,
        onRun: () => {},
        onClose: () => {},
      }),
    ),
  );

  test('is a menu of menu items, in groups named by their headings', () => {
    const [menu] = withRole(tags, 'menu');
    assert.equal(menu.props['aria-label'], 'Actions for Report.pdf');
    assert.equal(withRole(tags, 'option').length, 0);
    assert.equal(withRole(tags, 'listbox').length, 0);
    const items = withRole(tags, 'menuitem');
    assert.equal(items.length, 3);
    assert.deepEqual(
      items.map(({ props }) => props['aria-keyshortcuts']),
      ['Enter', 'Meta+Shift+F', undefined],
    );
    const known = ids(tags);
    for (const group of withRole(tags, 'group')) {
      const named = group.props['aria-labelledby'] ?? group.props['aria-label'];
      if (group.props['aria-labelledby']) {
        assert.ok(known.has(group.props['aria-labelledby']));
      }
      // The first group, the item's own, has no heading, as in macOS menus.
      if (named === undefined) continue;
      assert.ok(named.length > 0);
    }
    assert.ok(withRole(tags, 'group').some((g) => g.props['aria-label']));
  });

  test('has a labelled filter field that points at the selected item', () => {
    const field = tags.find(({ name }) => name === 'input');
    assert.ok(field);
    assert.equal(field.props['aria-label'], 'Filter Actions');
    const [menu] = withRole(tags, 'menu');
    assert.equal(field.props['aria-controls'], menu.props.id);
    const [first] = withRole(tags, 'menuitem');
    assert.equal(field.props['aria-activedescendant'], first.props.id);
  });

  test('a row that holds a sub-menu says so, closed until it is opened', () => {
    const folded = tagsOf(
      renderToStaticMarkup(
        createElement(ActionPanel, {
          title: 'Report.pdf',
          moveKeys: DEFAULT_MOVE_KEYS,
          actions: [
            actions[0],
            {
              id: 'open-in-tool',
              title: 'Open With',
              group: 'tools',
              submenu: [
                { id: 'open-in-tool', title: 'Open in A', group: 'tools' },
                { id: 'open-in-tool', title: 'Open in B', group: 'tools' },
              ],
            },
          ] as never,
          confirming: null,
          onRun: () => {},
          onClose: () => {},
        }),
      ),
    );
    const items = withRole(folded, 'menuitem');
    // The sub-menu's own items aren't there until it opens.
    assert.equal(items.length, 2);
    assert.equal(withRole(folded, 'menu').length, 1);
    assert.equal(items[0].props['aria-haspopup'], undefined);
    assert.equal(items[1].props['aria-haspopup'], 'menu');
    assert.equal(items[1].props['aria-expanded'], 'false');
  });

  test('↑ and ↓ stop at the ends, ↵ runs, Esc and ⌘K close, ⇥ stays', () => {
    const plain = (key: string) => ({ key, metaKey: false });
    const rows = actions as never as ActionDescriptor[];
    const at = (selected: number) => ({ selected, open: false, sub: 0 });
    const step = (key: string, selected: number) => {
      const effect = menuKey(plain(key), at(selected), rows);
      assert.equal(effect?.kind, 'step');
      return effect?.kind === 'step' ? effect.step : assert.fail();
    };
    assert.equal(step('ArrowDown', 0).state.selected, 1);
    assert.equal(step('ArrowDown', 2).state.selected, 2);
    assert.equal(step('ArrowUp', 0).state.selected, 0);
    assert.equal(step('Enter', 1).run?.id, 'reveal');
    assert.equal(step('Escape', 1).close, true);
    assert.deepEqual(menuKey({ key: 'k', metaKey: true }, at(1), rows), {
      kind: 'close',
    });
    assert.deepEqual(menuKey(plain('Tab'), at(1), rows), { kind: 'stay' });
    // With nothing listed, the keys still stay in the menu, and Esc closes.
    assert.deepEqual(menuKey(plain('ArrowUp'), at(0), []), { kind: 'stay' });
    assert.deepEqual(menuKey(plain('Enter'), at(0), []), { kind: 'stay' });
    const none = menuKey(plain('Escape'), at(0), []);
    assert.ok(none?.kind === 'step' && none.step.close);
    // Typed: left to the filter field.
    assert.equal(menuKey(plain('k'), at(1), rows), null);
    assert.equal(menuKey(plain('s'), at(1), rows), null);
  });

  test('typing selects the first item whose name begins with it', () => {
    const titles = ['Open', 'Copy Path', 'Show in Finder', 'Share…'];
    assert.equal(typeSelect(titles, ''), 0);
    assert.equal(typeSelect(titles, 'sh'), 2);
    assert.equal(typeSelect(titles, 'SHA'), 3);
    assert.equal(typeSelect(titles, 'c'), 1);
    // Nothing begins so: the first, which is the best match.
    assert.equal(typeSelect(titles, 'path'), 0);
  });
});

describe('the result list', () => {
  const item = (id: string, title: string) => ({
    id,
    title,
    source: 'snippet',
    actions: ['do'],
  });
  const sections = [
    { heading: 'Suggestions', items: [item('a', 'Alpha') as never] },
    {
      heading: 'Commands',
      items: [item('b', 'Beta'), item('c', 'Gamma')] as never,
    },
  ];
  const draw = (selected: number, ticks?: Ticks) =>
    renderToStaticMarkup(
      createElement(ResultList, {
        sections,
        selected,
        ticks,
        onSelect: () => {},
        onRun: () => {},
      }),
    );
  const html = draw(1);
  const tags = tagsOf(html);
  /** Whether each row is said to be selected, in the list's order. */
  const said = (markup: string) =>
    withRole(tagsOf(markup), 'option').map(
      ({ props }) => props['aria-selected'],
    );

  test('is a listbox of options, the selected one said so', () => {
    const [list] = withRole(tags, 'listbox');
    assert.equal(list.props.id, 'launcher-results');
    const options = withRole(tags, 'option');
    assert.equal(options.length, 3);
    assert.deepEqual(said(html), ['false', 'true', 'false']);
    // The search field points at them by these ids.
    assert.deepEqual(
      options.map(({ props }) => props.id),
      ['launcher-result-0', 'launcher-result-1', 'launcher-result-2'],
    );
  });

  test('puts each section’s rows in a group named by its heading', () => {
    const groups = withRole(tags, 'group');
    assert.equal(groups.length, 2);
    assert.deepEqual(
      groups.map((group) => nameOf(html, group)),
      ['Suggestions', 'Commands'],
    );
    assert.deepEqual(
      groups.map(({ props }) => props['aria-labelledby']),
      ['launcher-results-heading-0', 'launcher-results-heading-1'],
    );
    // Each row is in its section's group, and that group in the list.
    const rows = rolesBetween(html, 'listbox', 'option');
    assert.equal(rows.length, 3);
    for (const between of rows) {
      assert.deepEqual(between, ['group']);
    }
  });

  test('holds only its sections’ groups and their options, each a real one with its state and place', () => {
    // Each element accessibility is shown, by its role, with the roles of
    // those it is inside: the list, its sections' groups, their options,
    // and in each the button accessibility presses. Elements with no role,
    // or role none, are left out, as Chromium leaves them out: a heading is
    // the text its group is named by.
    const shown: string[] = [];
    const open: (string | null)[] = [];
    for (const [, close, name, rest, selfClosed] of html.matchAll(
      /<(\/?)([a-z]+)((?:\s[^>]*?)?)(\/?)>/g,
    )) {
      if (close) {
        open.pop();
        continue;
      }
      const hidden =
        /\saria-hidden="true"/.test(rest) || open.includes('hidden');
      const explicit = /\srole="([^"]*)"/.exec(rest)?.[1];
      const role = hidden
        ? 'hidden'
        : (explicit ?? (name === 'button' ? 'button' : null));
      if (role && role !== 'none' && role !== 'hidden') {
        const inside = open.filter(
          (other): other is string => !!other && other !== 'none',
        );
        shown.push([...inside, role].join(' > '));
      }
      if (!selfClosed && !VOID.has(name)) open.push(role);
    }
    const row = [
      'listbox > group > option',
      'listbox > group > option > button',
    ];
    assert.deepEqual(shown, [
      'listbox',
      'listbox > group',
      ...row,
      'listbox > group',
      ...row,
      ...row,
    ]);
    // Every option says whether it is selected and where it is, as numbers.
    for (const { props } of withRole(tags, 'option')) {
      assert.match(props['aria-selected'], /^(true|false)$/);
      assert.match(props['aria-posinset'], /^[1-9]\d*$/);
      assert.equal(props['aria-setsize'], '3');
    }
  });

  test('shows a section’s heading as its group’s name, and leaves it out of its rows’ names', () => {
    // The heading is no row and no stop: plain text, which names its group.
    const headings = tags.filter(({ name }) => name === 'p');
    assert.equal(headings.length, 2);
    for (const heading of headings) {
      assert.equal(heading.props['aria-hidden'], undefined);
      assert.equal(heading.props.role, undefined);
      assert.equal(heading.props.tabindex, undefined);
    }
    // Each row is named by its own name alone, the first of a section too:
    // "Alpha Snippet", not "Suggestions Alpha Snippet".
    const options = withRole(tags, 'option');
    assert.deepEqual(
      options.map((option) => nameOf(html, option)),
      ['Alpha Snippet', 'Beta Snippet', 'Gamma Snippet'],
    );
    assert.deepEqual(
      options.map(({ props }) => props['aria-description']),
      [undefined, undefined, undefined],
    );
  });

  test('names each row by its own id only', () => {
    assert.deepEqual(
      withRole(tags, 'option').map(({ props }) => props['aria-labelledby']),
      [
        'launcher-result-0-name',
        'launcher-result-1-name',
        'launcher-result-2-name',
      ],
    );
  });

  test('says no heading in any row’s name however the selection moves', () => {
    for (const selected of [-1, 0, 1, 2]) {
      const markup = draw(selected);
      const names = withRole(tagsOf(markup), 'option').map((option) =>
        nameOf(markup, option),
      );
      for (const heading of ['Suggestions', 'Commands']) {
        assert.equal(
          names.filter((name) => name.includes(heading)).length,
          0,
          heading,
        );
      }
    }
  });

  test('names the first row of a section after one that shows nothing by itself', () => {
    // A section with no rows draws nothing, and the next one's first row
    // is still named by its own name only.
    const markup = renderToStaticMarkup(
      createElement(ResultList, {
        sections: [
          { heading: 'Just Finished', items: [] },
          { heading: 'Results', items: [item('d', 'Delta') as never] },
        ],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
      }),
    );
    const [option] = withRole(tagsOf(markup), 'option');
    assert.equal(nameOf(markup, option), 'Delta Snippet');
    assert.doesNotMatch(markup, /Just Finished/);
  });

  test('keeps each heading by its id beside its section’s rows', () => {
    // The list is placed by these: a heading found by its id, and the
    // selected row's heading as the one under the same parent.
    for (const [place, first] of [
      [0, 'launcher-result-0'],
      [1, 'launcher-result-1'],
    ] as const) {
      const at = html.indexOf(`<p id="launcher-results-heading-${place}"`);
      assert.ok(at >= 0, `heading ${place}`);
      const after = html.slice(at);
      assert.match(after, new RegExp(`^<p [^>]*>[^<]*</p><div id="${first}"`));
    }
  });

  test('says where each row is among all of them, across the sections', () => {
    const options = withRole(tags, 'option');
    assert.deepEqual(
      options.map(({ props }) => [
        props['aria-posinset'],
        props['aria-setsize'],
      ]),
      [
        ['1', '3'],
        ['2', '3'],
        ['3', '3'],
      ],
    );
    // A row with a button inside still says whether it is selected.
    assert.ok(options.every(({ props }) => props['aria-selected']));
  });

  test('says the selected row wherever the selection moves', () => {
    assert.deepEqual(said(draw(0)), ['true', 'false', 'false']);
    assert.deepEqual(said(draw(2)), ['false', 'false', 'true']);
    // With no row selected, as on an empty launcher with no row to start
    // on, none is said to be.
    assert.deepEqual(said(draw(-1)), ['false', 'false', 'false']);
  });

  test('says the rows chosen together, while there are any', () => {
    const ticks: Ticks = { ids: ['a', 'c'], anchor: 'a', base: [] };
    const markup = draw(1, ticks);
    assert.deepEqual(said(markup), ['true', 'false', 'true']);
    const [list] = withRole(tagsOf(markup), 'listbox');
    assert.equal(list.props['aria-multiselectable'], 'true');
    // With none chosen, the selected row again.
    assert.deepEqual(said(draw(1, NO_TICKS)), ['false', 'true', 'false']);
  });
});

/** For each element with `role`, the opening tags inside it. */
function insideEach(html: string, role: string): Tag[][] {
  const open: { role: string; inside: Tag[] | null }[] = [];
  const found: Tag[][] = [];
  for (const [, close, name, rest, selfClosed] of html.matchAll(
    /<(\/?)([a-z]+)((?:\s[^>]*?)?)(\/?)>/g,
  )) {
    if (close) {
      open.pop();
      continue;
    }
    const [tag] = tagsOf(`<${name}${rest}>`);
    for (const { inside } of open) inside?.push(tag);
    const inside = tag.props.role === role ? [] : null;
    if (inside) found.push(inside);
    if (!selfClosed && !VOID.has(name))
      open.push({ role: tag.props.role, inside });
  }
  return found;
}

describe('pressing a row of the result list through accessibility', () => {
  const row = (id: string, more: object = {}) => ({
    id,
    title: id,
    source: 'snippet',
    actions: ['do'],
    ...more,
  });
  const draw = (items: object[]) =>
    renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Results', items: items as never }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
      }),
    );

  test('every row holds one button, which VoiceOver can press', () => {
    // On macOS an option is read as plain text, which offers no press.
    const html = draw([row('Extract Text'), row('Capture Window')]);
    const rows = insideEach(html, 'option');
    assert.equal(rows.length, 2);
    for (const inside of rows) {
      const buttons = inside.filter(({ name }) => name === 'button');
      assert.equal(buttons.length, 1);
      assert.equal(buttons[0].props.type, 'button');
      // Never where ⇥ or the arrows would stop: the keys stay in the field.
      assert.equal(buttons[0].props.tabindex, '-1');
    }
    // None but the rows'.
    assert.equal(
      tagsOf(html).filter(({ name }) => name === 'button').length,
      2,
    );
  });

  test('the row names itself once; its button says what a press does', () => {
    // A row read from what it shows: the option is named by it alone, not
    // by its section's heading, and the button around it is called by what
    // a press does, not by the row.
    const plain = draw([row('Extract Text', { subtitle: 'PDF' })]);
    const tags = tagsOf(plain);
    const [option] = withRole(tags, 'option');
    const [button] = tags.filter(({ name }) => name === 'button');
    const own = option.props['aria-labelledby'];
    assert.equal(own, 'launcher-result-0-name');
    const shown = tags.find(({ props }) => props.id === own);
    assert.ok(shown);
    assert.equal(shown.name, 'span');
    assert.equal(option.props['aria-label'], undefined);
    assert.equal(nameOf(plain, option), 'Extract Text PDF Snippet');
    assert.ok(button.props['aria-label']);
    assert.doesNotMatch(button.props['aria-label'], /Extract Text|PDF/);
    assert.equal(button.props.id, undefined);
    assert.equal(button.props['aria-labelledby'], undefined);
    // A row with a spoken name of its own: only the row is named by it,
    // through an element that is never read on its own.
    const ran = draw([
      row('run:1', { source: 'run', title: 'Compress PDF', actions: ['open'] }),
    ]);
    const ranTags = tagsOf(ran);
    const [runOption] = withRole(ranTags, 'option');
    const [runButton] = ranTags.filter(({ name }) => name === 'button');
    assert.equal(runOption.props['aria-label'], undefined);
    const runOwn = runOption.props['aria-labelledby'];
    assert.equal(runOwn, 'launcher-result-0-name');
    const spoken = ranTags.find(({ props }) => props.id === runOwn);
    assert.ok(spoken);
    assert.equal(spoken.props.hidden, '');
    const name = nameOf(ran, runOption);
    assert.match(name, /^Compress PDF/);
    assert.ok(runButton.props['aria-label']);
    assert.doesNotMatch(runButton.props['aria-label'], /Compress PDF/);
    assert.ok(!name.includes(runButton.props['aria-label']));
  });

  test('a row’s button says what ↵ does with it, as the footer does', () => {
    const html = draw([
      row('command:capture-window', {
        source: 'command',
        title: 'Capture Window',
        actions: ['run'],
      }),
      row('file:a', { source: 'file', kind: 'file', actions: ['open'] }),
    ]);
    const labels = tagsOf(html)
      .filter(({ name }) => name === 'button')
      .map(({ props }) => props['aria-label']);
    assert.deepEqual(labels, [
      footerTitle('run', {
        id: 'command:capture-window',
        source: 'command',
        actions: ['run'],
      } as never),
      footerTitle('open', {
        id: 'file:a',
        source: 'file',
        actions: ['open'],
      } as never),
    ]);
  });

  test('a row’s button is described by the row’s title, never named by it', () => {
    // VoiceOver says "Run Command, Capture Window" on the button: its name
    // is what a press does, and the title follows once, as its description.
    const html = draw([
      row('command:capture-window', {
        source: 'command',
        title: 'Capture Window',
        subtitle: 'Offlane',
        actions: ['run'],
      }),
      row('run:1', {
        source: 'run',
        title: 'Compress PDF',
        subtitle: 'Saved as a.pdf',
        actions: ['open'],
      }),
    ]);
    const buttons = tagsOf(html).filter(({ name }) => name === 'button');
    assert.equal(buttons.length, 2);
    assert.deepEqual(
      buttons.map(({ props }) => props['aria-describedby']),
      ['launcher-result-0-title', 'launcher-result-1-title'],
    );
    assert.deepEqual(
      buttons.map(({ props }) => textOf(html, props['aria-describedby'])),
      ['Capture Window', 'Compress PDF'],
    );
    for (const { props } of buttons) {
      assert.doesNotMatch(props['aria-label'], /Capture Window|Compress PDF/);
      assert.equal(props['aria-labelledby'], undefined);
    }
    // The title is drawn inside the button, and is no name of the row's on
    // its own: the row is still named as before.
    const [command] = withRole(tagsOf(html), 'option');
    assert.equal(nameOf(html, command), 'Capture Window Offlane Command');
  });

  test('a dial’s button is described by what the row says of it', () => {
    // A dial draws no title of its own: what names the row describes it.
    const stop = { label: '1h', title: 'For 1 Hour', note: 'Until 12:35' };
    const html = renderToStaticMarkup(
      createElement(ResultList, {
        sections: [
          {
            heading: 'Don’t Sleep',
            items: [row('phrase:1', { source: 'phrase' })] as never,
          },
        ],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
        dialOf: () => ({ stop, at: 0, stops: [stop], share: 0 }),
      }),
    );
    const [button] = tagsOf(html).filter(({ name }) => name === 'button');
    assert.equal(button.props['aria-describedby'], 'launcher-result-0-name');
    assert.equal(
      textOf(html, 'launcher-result-0-name'),
      'For 1 Hour, Until 12:35, 1 of 1',
    );
  });

  test('each row is named by what it shows, not another row', () => {
    const html = draw([row('a'), row('b'), row('c')]);
    const ids = withRole(tagsOf(html), 'option').map(({ props }) =>
      props['aria-labelledby'].split(' ').at(-1),
    );
    assert.equal(new Set(ids).size, 3);
    for (const id of ids) assert.match(html, new RegExp(`<span id="${id}"`));
  });
});

describe('a form', () => {
  const html = renderToStaticMarkup(
    createElement(FormView, {
      viewId: 'view',
      view: {
        type: 'form',
        title: 'Create Quicklink',
        submit: 'Create Quicklink',
        fields: [
          {
            kind: 'text',
            id: 'name',
            label: 'Name',
            value: '',
            required: true,
            hint: 'What it is called',
          },
          { kind: 'text', id: 'note', label: 'Note', value: '' },
          {
            kind: 'dropdown',
            id: 'app',
            label: 'Open With',
            value: 'safari',
            options: [{ value: 'safari', label: 'Safari' }],
          },
          { kind: 'hotkey', id: 'key', label: 'Hotkey', value: '' },
          { kind: 'checkbox', id: 'on', label: 'Enabled', value: true },
        ],
      } as never,
      kept: undefined,
      combo: null,
      toast: null,
      onKeep: () => {},
      onSubmit: async () => ({ errors: {} }),
      onTool: async () => null,
      onBack: () => {},
    }),
  );
  const tags = tagsOf(html);
  const controls = tags.filter(({ props }) => props['data-field']);
  const control = (field: string) =>
    controls.find(({ props }) => props['data-field'] === field)!;
  const known = ids(tags);

  test('gives every field a name', () => {
    const labelled = new Set(
      tags.filter(({ name }) => name === 'label').map(({ props }) => props.for),
    );
    assert.equal(controls.length, 5);
    for (const { props } of controls) {
      assert.ok(labelled.has(props.id), `${props['data-field']} has a label`);
    }
    // A button's own words would be its name otherwise: its label first.
    for (const field of ['app', 'key']) {
      const { props } = control(field);
      assert.deepEqual(props['aria-labelledby'].split(' '), [
        `${props.id}-label`,
        props.id,
      ]);
      assert.ok(known.has(`${props.id}-label`));
    }
  });

  test('says which fields are required', () => {
    assert.equal(control('name').props['aria-required'], 'true');
    assert.equal(control('note').props['aria-required'], undefined);
  });

  test('ties a field to the note under it', () => {
    const described = control('name').props['aria-describedby'];
    assert.ok(described && known.has(described));
    assert.equal(control('note').props['aria-describedby'], undefined);
  });

  test('shows where the keys are with the focus token', () => {
    const boxes = tags.filter(({ props }) =>
      props.class?.includes('rounded-launcher-field-css'),
    );
    assert.ok(boxes.length >= 4);
    for (const box of boxes) {
      assert.match(box.props.class, /ring-launcher-focus/);
    }
    assert.match(
      control('on').props.class,
      /focus-visible:outline-launcher-focus/,
    );
    assert.match(control('app').props.class, /focus:ring-launcher-focus/);
    assert.match(control('key').props.class, /focus:ring-launcher-focus/);
  });

  test('goes from field to field in the order they are shown', () => {
    assert.deepEqual(
      controls.map(({ props }) => props['data-field']),
      ['name', 'note', 'app', 'key', 'on'],
    );
    // Nothing is taken out of the order, or put before it.
    for (const { props } of controls) {
      assert.ok(!props.tabindex || Number(props.tabindex) === 0);
    }
  });
});

describe('the core’s quicklink form, as the core it ships sends it', () => {
  // Taken from the released core's own record of a launcher's session, so
  // a field the core adds, drops or changes is drawn here as it would be
  // in the panel.
  const recorded = JSON.parse(
    readFileSync(
      require
        .resolve('offlane-core/package.json')
        .replace(/package\.json$/, 'tests/fixtures/launcher/messages.json'),
      'utf8',
    ),
  ) as unknown;
  type Sent = { fields: { id: string; kind: string }[] };
  /** The first form of that title anywhere in what was recorded. */
  const formIn = (value: unknown): Sent | null => {
    if (typeof value !== 'object' || value === null) return null;
    const one = value as Record<string, unknown>;
    if (one.type === 'form' && one.title === 'Create Quicklink') {
      return one as Sent;
    }
    for (const inside of Object.values(one)) {
      const form = formIn(inside);
      if (form) return form;
    }
    return null;
  };
  const view = formIn(recorded);
  assert.ok(view, 'the recorded session opens Create Quicklink');
  const html = renderToStaticMarkup(
    createElement(FormView, {
      viewId: 'view',
      view: view as never,
      kept: undefined,
      combo: null,
      toast: null,
      onKeep: () => {},
      onSubmit: async () => ({ errors: {} }),
      onTool: async () => null,
      onBack: () => {},
    }),
  );
  const tags = tagsOf(html);
  const control = (field: string) =>
    tags.find(({ props }) => props['data-field'] === field);

  test('draws every field it sends, in its order', () => {
    assert.deepEqual(
      tags
        .filter(({ props }) => props['data-field'])
        .map(({ props }) => props['data-field']),
      view.fields.map(({ id }) => id),
    );
  });

  test('the name and the alias are apart, and neither is required', () => {
    for (const field of ['name', 'alias']) {
      assert.equal(control(field)?.name, 'input', field);
      assert.equal(control(field)?.props['aria-required'], undefined, field);
    }
    assert.equal(control('template')?.props['aria-required'], 'true');
  });

  test('the icon is picked at the end of the alias’s box', () => {
    const alias = html.indexOf('data-field="alias"');
    const icon = html.indexOf('data-field="icon"');
    const name = html.indexOf('data-field="name"');
    assert.ok(name < alias && alias < icon);
    // Nothing else is drawn between them: the picker is in the same box.
    assert.doesNotMatch(html.slice(alias, icon), /<label/);
  });
});

describe('a hotkey field while Combo Key runs', () => {
  const draw = (value: string, combo: { shift: boolean } | null) =>
    renderToStaticMarkup(
      createElement(FormView, {
        viewId: 'view',
        view: {
          type: 'form',
          title: 'Set Hotkey',
          submit: 'Save',
          fields: [{ kind: 'hotkey', id: 'key', label: 'Hotkey', value }],
        } as never,
        kept: undefined,
        combo,
        toast: null,
        onKeep: () => {},
        onSubmit: async () => ({ errors: {} }),
        onTool: async () => null,
        onBack: () => {},
      }),
    );
  /** What the field's button holds, markup and all. */
  const button = (html: string) =>
    /<button[^>]*data-field="key"[^>]*>(.*?)<\/button>/.exec(html)?.[1];

  test('writes its modifiers as ✦, and says them in words', () => {
    const inside = button(draw('Control+Alt+Command+L', { shift: false }));
    assert.equal(
      inside,
      '<span aria-hidden="true">✦L</span>' +
        '<span class="sr-only">Control Option Command L</span>',
    );
  });

  test('writes a hotkey as it is while Combo Key is off', () => {
    assert.equal(button(draw('Control+Alt+Command+L', null)), '⌃⌥⌘L');
  });

  test('writes a hotkey without all its modifiers as it is', () => {
    assert.equal(button(draw('Control+Alt+L', { shift: false })), '⌃⌥L');
  });
});
