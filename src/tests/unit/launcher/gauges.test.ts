// SPDX-License-Identifier: GPL-3.0-or-later
// The menu bar's gauges as the app draws them: what it takes from the core
// and what it refuses, the words in the menu bar, the menu each opens, the
// items kept in order, and the gauges turned on and off in Settings.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { MenuItemConstructorOptions } from 'electron';

import type {
  CarryOut,
  CoreLauncher,
  LauncherFace,
} from 'offlane-core/dist/core.js';
import type {
  GaugeId,
  GaugeLine,
  GaugeMenu,
} from 'offlane-core/shared/system/gauges';
import {
  GaugeItems,
  gaugeMenuItems,
} from '../../../main/launcher/screen/gauges';
import { GAUGES_TOPIC, localLink } from '../../../main/launcher/screen/link';
import {
  gaugeLinesOf,
  gaugeMenuOf,
  gaugeTitle,
  sameGauges,
  withGauge,
} from '../../../shared/launcher/gauges';

const CPU: GaugeLine = {
  id: 'cpu',
  title: '12%',
  level: 0.12,
  label: 'CPU 12%',
};
const NETWORK: GaugeLine = {
  id: 'network',
  title: '↓ 1.2 MB/s ↑ 4 KB/s',
  level: null,
  label: 'Network ↓ 1.2 MB/s ↑ 4 KB/s',
};

describe('the gauges the core says to draw', () => {
  test('a list of them is taken in its order', () => {
    assert.deepEqual(gaugeLinesOf([NETWORK, CPU]), [NETWORK, CPU]);
    assert.deepEqual(gaugeLinesOf([]), []);
  });

  test('what isn’t a list changes nothing', () => {
    assert.equal(gaugeLinesOf(null), null);
    assert.equal(gaugeLinesOf({ 0: CPU }), null);
    assert.equal(gaugeLinesOf('cpu'), null);
  });

  test('those that can’t be drawn are left out, and each shows once', () => {
    assert.deepEqual(
      gaugeLinesOf([
        { ...CPU, id: 'gpu' },
        { ...CPU, title: 12 },
        { ...CPU, label: undefined },
        null,
        CPU,
        { ...CPU, title: '99%' },
      ]),
      [CPU],
    );
  });

  test('a level is kept between 0 and 1, and none if it isn’t a number', () => {
    const [over] = gaugeLinesOf([{ ...CPU, level: 7 }]) ?? [];
    const [under] = gaugeLinesOf([{ ...CPU, level: -1 }]) ?? [];
    const [none] = gaugeLinesOf([{ ...CPU, level: 'full' }]) ?? [];
    assert.equal(over.level, 1);
    assert.equal(under.level, 0);
    assert.equal(none.level, null);
  });

  test('long words are cut, and nothing else is kept', () => {
    const [line] =
      gaugeLinesOf([
        { ...CPU, title: 'x'.repeat(500), label: 'y'.repeat(500), path: '/' },
      ]) ?? [];
    assert.equal(line.title.length, 40);
    assert.equal(line.label.length, 100);
    assert.deepEqual(Object.keys(line).sort(), [
      'id',
      'label',
      'level',
      'title',
    ]);
  });
});

describe('a gauge’s menu from the core', () => {
  const MENU: GaugeMenu = {
    id: 'cpu',
    title: 'CPU',
    lines: ['User: 10%', 'System: 2%', 'Idle: 88%'],
    apps: [{ name: 'Safari', value: '40%' }],
  };

  test('one for the gauge clicked is taken', () => {
    assert.deepEqual(gaugeMenuOf(MENU, 'cpu'), MENU);
  });

  test('one for another gauge, or not a menu, is refused', () => {
    assert.equal(gaugeMenuOf(MENU, 'memory'), null);
    assert.equal(gaugeMenuOf(null, 'cpu'), null);
    assert.equal(gaugeMenuOf({ ...MENU, title: 3 }, 'cpu'), null);
    assert.equal(gaugeMenuOf({ ...MENU, lines: 'User' }, 'cpu'), null);
    assert.equal(gaugeMenuOf({ ...MENU, apps: undefined }, 'cpu'), null);
  });

  test('only strings are kept, short ones, and not many', () => {
    const menu = gaugeMenuOf(
      {
        ...MENU,
        lines: [...Array.from({ length: 30 }, () => 'z'.repeat(300)), 4],
        apps: [
          { name: 'One', value: 1 },
          ...Array.from({ length: 9 }, (_, at) => ({
            name: `App ${at}`,
            value: '1%',
          })),
        ],
      },
      'cpu',
    );
    assert.ok(menu);
    assert.equal(menu.lines.length, 12);
    assert.equal(menu.lines[0].length, 200);
    assert.deepEqual(
      menu.apps.map(({ name }) => name),
      ['App 0', 'App 1', 'App 2', 'App 3', 'App 4'],
    );
  });

  test('a connection test is the network’s alone, and must be one', () => {
    const test = { running: false, last: '245 Mbps down, 22 Mbps up' };
    assert.equal(gaugeMenuOf({ ...MENU, test }, 'cpu')?.test, undefined);
    const network = { ...MENU, id: 'network', title: 'Network' };
    assert.deepEqual(gaugeMenuOf({ ...network, test }, 'network')?.test, test);
    assert.equal(
      gaugeMenuOf(
        { ...network, test: { running: 'yes', last: null } },
        'network',
      )?.test,
      undefined,
    );
    assert.equal(
      gaugeMenuOf({ ...network, test: { running: true, last: 5 } }, 'network')
        ?.test,
      undefined,
    );
  });
});

describe('what a gauge says in the menu bar', () => {
  test('each starts with its name but the network, whose arrows say it', () => {
    assert.equal(gaugeTitle(CPU), 'CPU 12%');
    assert.equal(gaugeTitle({ id: 'memory', title: '63%' }), 'Memory 63%');
    assert.equal(gaugeTitle({ id: 'battery', title: '2:15' }), 'Battery 2:15');
    assert.equal(gaugeTitle(NETWORK), NETWORK.title);
  });

  test('two lists are the same only with the same gauges in order', () => {
    assert.ok(sameGauges([CPU, NETWORK], [CPU, NETWORK]));
    assert.ok(!sameGauges([NETWORK, CPU], [CPU, NETWORK]));
    assert.ok(!sameGauges([CPU], [CPU, NETWORK]));
  });
});

describe('turning a gauge on or off in Settings', () => {
  test('it keeps the gauges’ own order', () => {
    assert.deepEqual(withGauge(['network'], 'cpu', true), ['cpu', 'network']);
    assert.deepEqual(withGauge(['cpu', 'network'], 'cpu', false), ['network']);
    assert.deepEqual(withGauge(['cpu'], 'cpu', true), ['cpu']);
    assert.deepEqual(withGauge([], 'battery', false), []);
  });
});

describe('the menu a gauge opens', () => {
  const actions = () => {
    const done: string[] = [];
    return {
      done,
      actions: {
        testConnection: () => void done.push('test'),
        openSettings: () => void done.push('settings'),
        openBoard: () => void done.push('board'),
      },
    };
  };
  const labels = (items: MenuItemConstructorOptions[]) =>
    items.map((item) => item.label ?? item.type);
  const click = (items: MenuItemConstructorOptions[], label: string) => {
    const item = items.find((one) => one.label === label);
    assert.ok(item?.click, label);
    (item.click as () => void)();
  };

  test('its details, then the apps using the most, none of them pressable', () => {
    const { actions: given, done } = actions();
    const items = gaugeMenuItems(
      'memory',
      {
        id: 'memory',
        title: 'Memory',
        lines: ['Used: 6.1 GB of 8.6 GB'],
        apps: [{ name: 'Tom & Jerry', value: '1.2 GB' }],
      },
      given,
    );
    assert.deepEqual(labels(items), [
      'Memory',
      'Used: 6.1 GB of 8.6 GB',
      'separator',
      'Using the Most',
      'Tom && Jerry: 1.2 GB',
      'separator',
      'Open Activity Board',
      'Launcher Settings…',
    ]);
    for (const item of items.slice(1, -2)) assert.ok(!item.click);
    click(items, 'Launcher Settings…');
    click(items, 'Open Activity Board');
    assert.deepEqual(done, ['settings', 'board']);
  });

  test('with no apps measured, none are listed', () => {
    const items = gaugeMenuItems(
      'cpu',
      { id: 'cpu', title: 'CPU', lines: ['Idle: 99%'], apps: [] },
      actions().actions,
    );
    assert.ok(!labels(items).includes('Using the Most'));
  });

  test('the network’s offers Test Connection, and how the last one went', () => {
    const { actions: given, done } = actions();
    const menu: GaugeMenu = {
      id: 'network',
      title: 'Network',
      lines: ['Local address: 192.168.1.4'],
      apps: [],
      test: { running: false, last: '245 Mbps down, 22 Mbps up' },
    };
    const items = gaugeMenuItems('network', menu, given);
    assert.deepEqual(labels(items).slice(2, 5), [
      'separator',
      'Test Connection',
      'Last Test: 245 Mbps down, 22 Mbps up',
    ]);
    click(items, 'Test Connection');
    assert.deepEqual(done, ['test']);
  });

  test('none is offered while one is under way', () => {
    const items = gaugeMenuItems(
      'network',
      {
        id: 'network',
        title: 'Network',
        lines: [],
        apps: [],
        test: { running: true, last: null },
      },
      actions().actions,
    );
    const testing = items.find((item) => item.label === 'Testing Connection…');
    assert.equal(testing?.enabled, false);
    assert.ok(!labels(items).includes('Test Connection'));
  });

  test('when the core couldn’t be asked, it says so under the gauge’s name', () => {
    const items = gaugeMenuItems('battery', null, actions().actions);
    assert.deepEqual(labels(items), [
      'Battery',
      'It couldn’t be read just now.',
      'separator',
      'Open Activity Board',
      'Launcher Settings…',
    ]);
  });
});

/** Menu bar items that keep what is drawn in them, in the order made. */
function fakeItems() {
  const made: { id: GaugeId; drawn: string[]; gone: boolean }[] = [];
  const items = new GaugeItems((id) => {
    const one = { id, drawn: [] as string[], gone: false };
    made.push(one);
    return {
      setTitle: (title) => void one.drawn.push(`title ${title}`),
      setLabel: (label) => void one.drawn.push(`label ${label}`),
      destroy: () => {
        one.gone = true;
      },
    };
  });
  const showing = () => made.filter(({ gone }) => !gone);
  return { items, made, showing };
}

describe('the gauges’ items in the menu bar', () => {
  test('they are made last first, so they read in order from the left', () => {
    const { items, made } = fakeItems();
    items.sync([CPU, NETWORK]);
    assert.deepEqual(
      made.map(({ id }) => id),
      ['network', 'cpu'],
    );
    assert.deepEqual(made[1].drawn, ['title CPU 12%', 'label CPU 12%']);
    assert.ok(items.any());
  });

  test('only what changed is drawn again', () => {
    const { items, made } = fakeItems();
    items.sync([CPU, NETWORK]);
    items.sync([{ ...CPU, title: '13%', label: 'CPU 13%' }, NETWORK]);
    items.sync([{ ...CPU, title: '13%', label: 'CPU 13%' }, NETWORK]);
    assert.equal(made.length, 2);
    assert.deepEqual(made[1].drawn.slice(2), [
      'title CPU 13%',
      'label CPU 13%',
    ]);
    assert.equal(made[0].drawn.length, 2);
  });

  test('a gauge turned on or off makes them all again, in order', () => {
    const { items, made, showing } = fakeItems();
    items.sync([NETWORK]);
    items.sync([CPU, NETWORK]);
    assert.ok(made[0].gone);
    assert.deepEqual(
      showing().map(({ id }) => id),
      ['network', 'cpu'],
    );
    items.sync([CPU]);
    assert.deepEqual(
      showing().map(({ id }) => id),
      ['cpu'],
    );
  });

  test('afresh, the same gauges are made again beside a new icon', () => {
    const { items, made, showing } = fakeItems();
    items.sync([CPU]);
    items.sync([CPU], true);
    assert.equal(made.length, 2);
    assert.equal(showing().length, 1);
    assert.deepEqual(showing()[0].drawn, ['title CPU 12%', 'label CPU 12%']);
  });

  test('with none to show, none is left in the menu bar', () => {
    const { items, showing } = fakeItems();
    items.sync([CPU, NETWORK]);
    items.sync([]);
    assert.deepEqual(showing(), []);
    assert.ok(!items.any());
    items.sync([CPU]);
    items.clear();
    assert.deepEqual(showing(), []);
  });
});

describe('the gauges of the core in this process', () => {
  /** The service, with only what the gauges need, and what it publishes
   *  through the face it was given. */
  const inProcess = (menu: () => Promise<unknown>) => {
    let given: LauncherFace | null = null;
    let lines: unknown = [CPU];
    const tested: string[] = [];
    const core = {
      attach: (face: LauncherFace) => {
        given = face;
      },
      service: {
        gauges: () => lines,
        gaugeMenu: () => menu(),
        testConnection: () => void tested.push('test'),
      },
    } as unknown as CoreLauncher;
    const published: string[] = [];
    const overheard: string[] = [];
    const link = localLink(core, (topic) => void overheard.push(topic));
    const face = {
      publish: (topic: string) => void published.push(topic),
    } as unknown as LauncherFace;
    void link.join(face, (async () => true) as CarryOut);
    const publish = (topic: string, data: unknown) =>
      (given as unknown as LauncherFace).publish(topic, data);
    return {
      link,
      publish,
      published,
      overheard,
      tested,
      setLines: (next: unknown) => {
        lines = next;
      },
    };
  };

  test('their changes are heard by main, not sent to the panel', () => {
    const { link, publish, published, overheard, setLines } = inProcess(
      async () => null,
    );
    let heard = 0;
    link.followGauges(() => {
      heard += 1;
    });
    setLines([NETWORK]);
    publish(GAUGES_TOPIC, [NETWORK]);
    publish('launcher:results', []);
    assert.equal(heard, 1);
    assert.deepEqual(link.gauges(), [NETWORK]);
    assert.deepEqual(published, ['launcher:results']);
    assert.deepEqual(overheard, ['launcher:results']);
  });

  test('what the service says is checked as the core’s is', async () => {
    const { link, setLines, tested } = inProcess(async () => ({
      id: 'cpu',
      title: 'CPU',
      lines: [],
      apps: [],
    }));
    setLines('not a list');
    assert.deepEqual(link.gauges(), []);
    assert.equal(await link.gaugeMenu('memory'), null);
    assert.deepEqual(await link.gaugeMenu('cpu'), {
      id: 'cpu',
      title: 'CPU',
      lines: [],
      apps: [],
    });
    link.testConnection();
    assert.deepEqual(tested, ['test']);
  });

  test('a menu that fails is none, not a rejection', async () => {
    const { link } = inProcess(async () => {
      throw new Error('nettop went');
    });
    const errors = console.error;
    console.error = () => {};
    try {
      assert.equal(await link.gaugeMenu('network'), null);
    } finally {
      console.error = errors;
    }
  });
});
