import path from 'node:path';

import {
  app,
  Menu,
  type MenuItemConstructorOptions,
  nativeImage,
  Tray,
} from 'electron';

import { brand } from 'offlane-core/shared/brand';
import type { GaugeId } from 'offlane-core/shared/system/gauges';
import { labelMenuBarItem } from './appearance';
import type { GaugeItem } from './gauges';

import { GAUGE_GUIDS, TRAY_GUID } from './trayMenu';

/** Gives a menu bar item, by its GUID, a name VoiceOver reads. */
type LabelItem = (guid: string, label: string) => boolean;

/** Black on transparent, and named …Template, so macOS draws it to suit the
 *  menu bar; the @2x beside it is found by name. */
const iconFile = () =>
  path.join(
    app.isPackaged
      ? process.resourcesPath
      : path.join(app.getAppPath(), 'assets', 'brand'),
    'trayTemplate.png',
  );

/**
 * The menu bar icon. Its menu is made each time it opens, so what it lists is
 * never old: at once, or once the core has said what it lists. VoiceOver
 * reads it as Offlane; its tooltip, which changes, is read as help.
 */
export function createTray(
  menu: () =>
    | MenuItemConstructorOptions[]
    | Promise<MenuItemConstructorOptions[]>,
  label: LabelItem = labelMenuBarItem,
): Tray {
  const tray = new Tray(iconFile(), TRAY_GUID);
  tray.setToolTip(brand.productName);
  label(TRAY_GUID, brand.productName);
  const popUp = (items: MenuItemConstructorOptions[]) => {
    if (!tray.isDestroyed()) {
      tray.popUpContextMenu(Menu.buildFromTemplate(items));
    }
  };
  const open = () => {
    const items = menu();
    if (!(items instanceof Promise)) return popUp(items);
    items.then(popUp, (error: unknown) =>
      console.error('[launcher] The menu couldn’t be made:', error),
    );
  };
  tray.on('click', open);
  tray.on('right-click', open);
  return tray;
}

/**
 * A gauge's item in the menu bar: words alone, no picture, in digits of
 * one width so it doesn't change size as they change. Its menu is asked for
 * each time it is clicked, as the gauge's details are read only then.
 */
export function createGaugeItem(
  id: GaugeId,
  menu: () => Promise<MenuItemConstructorOptions[]>,
  label: LabelItem = labelMenuBarItem,
): GaugeItem {
  const guid = GAUGE_GUIDS[id];
  const tray = new Tray(nativeImage.createEmpty(), guid);
  const open = () => {
    menu().then(
      (items) => {
        if (!tray.isDestroyed()) {
          tray.popUpContextMenu(Menu.buildFromTemplate(items));
        }
      },
      (error: unknown) =>
        console.error('[launcher] The gauge’s menu couldn’t be made:', error),
    );
  };
  tray.on('click', open);
  tray.on('right-click', open);
  return {
    setTitle: (title) => {
      if (!tray.isDestroyed()) {
        tray.setTitle(title, { fontType: 'monospacedDigit' });
      }
    },
    setLabel: (text) => {
      if (tray.isDestroyed()) return;
      tray.setToolTip(text);
      // Read by VoiceOver as the item's name, rather than its digits alone.
      label(guid, text);
    },
    destroy: () => {
      if (!tray.isDestroyed()) tray.destroy();
    },
  };
}
