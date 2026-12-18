// SPDX-License-Identifier: GPL-3.0-or-later
// Carries out what the launcher's service decided, one effect after
// another, in the order it listed them. It decides nothing itself: every
// path and link in an effect came from the service. No Electron import:
// what it needs of Electron is passed in, so unit tests can load it.
import type {
  AppWindow,
  Effect,
  LauncherSound,
  PasteContent,
} from 'offlane-core/shared/launcher/effects';
import {
  LAUNCHER_IPC,
  type OpenRequest,
} from 'offlane-core/shared/launcher/types';
import { pressOnShow } from '../../../shared/launcher/formRules';

/** The panel, as the executor uses it. */
export interface ExecutorPanel {
  show(): void;
  hide(): Promise<void>;
  isVisible(): boolean;
  keepOpen(on: boolean): void;
  preview(file: string): void;
  dragOut(files: string[]): Promise<void>;
}

/** What carrying out effects needs of Electron and the rest of the screen. */
export interface ExecutorDeps {
  panel: ExecutorPanel;
  /** Tells the launcher page something, if it is there. */
  publish(channel: string, data: unknown): void;
  /** Opens a web link, or another app's. */
  openExternal(url: string): Promise<void>;
  /** Opens a file or folder; empty for success, else why it failed. */
  openPath(file: string): Promise<string>;
  /** Opens a link or a file in one app. */
  openIn(appPath: string, target: string): Promise<void>;
  /** Shows these in Finder, with Finder in front. */
  reveal(paths: string[]): Promise<void>;
  writeText(text: string): Promise<void>;
  writeFiles(files: string[]): Promise<void>;
  writeImage(png: Uint8Array): Promise<void>;
  /** Pastes into the app in front; whether it was pasted. */
  paste(content: PasteContent, cursorBack: number): Promise<boolean>;
  /** Replaces a keyword typed in the app in front with its snippet;
   *  whether it was pasted. */
  expand(effect: Extract<Effect, { kind: 'expand' }>): Promise<boolean>;
  /** Offers these files to be sent by AirDrop. */
  airDrop(files: string[]): Promise<void>;
  /** Opens a route of the main window's page, the panel gone first. */
  openPage(request: OpenRequest): Promise<void>;
  beep(): void;
  /** Plays one of the screen's short sounds. */
  sound(sound: LauncherSound): void;
  menuBarNote(text: string): void;
  /** Opens one of the app's own windows (the Activity Board, Disk Tidy),
   *  bringing Offlane forward. */
  openWindow(window: AppWindow): void;
}

/**
 * A picture's bytes. An effect that came over the core's connection is
 * JSON, where a Buffer is `{ type: 'Buffer', data: [...] }`: read as bytes
 * as it is, that is an empty picture, with no error. One with nothing in it
 * throws, so it is never said to be copied.
 */
export function pictureBytes(png: unknown): Uint8Array {
  const bytes =
    png instanceof Uint8Array
      ? png
      : Array.isArray((png as { data?: unknown } | null)?.data)
        ? Uint8Array.from((png as { data: number[] }).data)
        : null;
  if (!bytes?.length) throw new Error('That picture couldn’t be read');
  return bytes;
}

/** Carries out one effect; what it answers (a paste's success). */
async function carryOutOne(
  effect: Effect,
  deps: ExecutorDeps,
): Promise<boolean> {
  switch (effect.kind) {
    case 'hide':
      await deps.panel.hide();
      return true;
    case 'show':
      if (!deps.panel.isVisible()) deps.panel.show();
      return true;
    case 'keepOpen':
      deps.panel.keepOpen(true);
      return true;
    case 'toast':
      if (deps.panel.isVisible()) {
        deps.publish(LAUNCHER_IPC.context, { note: effect.text });
      }
      return true;
    case 'pushView': {
      if (!deps.panel.isVisible()) deps.panel.show();
      // A button to press as it shows goes with it, where it is a short
      // name: the page presses only one it knows, as the person would.
      const press = pressOnShow(effect.press);
      deps.publish(LAUNCHER_IPC.pushView, {
        viewId: effect.viewId,
        view: effect.view,
        ...(press !== undefined && { press }),
      });
      return true;
    }
    case 'open': {
      const target = 'url' in effect ? effect.url : effect.path;
      if (effect.app) await deps.openIn(effect.app, target);
      else if ('url' in effect) await deps.openExternal(effect.url);
      else {
        // An empty string is success; anything else is why it failed.
        const problem = await deps.openPath(effect.path);
        if (problem) throw new Error(problem);
      }
      return true;
    }
    case 'reveal':
      await deps.reveal(effect.paths);
      return true;
    case 'copy':
      if ('text' in effect) await deps.writeText(effect.text);
      else if ('files' in effect) await deps.writeFiles(effect.files);
      else await deps.writeImage(pictureBytes(effect.png));
      return true;
    case 'paste':
      return deps.paste(effect.content, effect.cursorBack ?? 0);
    case 'expand':
      return deps.expand(effect);
    case 'quickLook':
      deps.panel.preview(effect.path);
      return true;
    case 'openPage':
      await deps.openPage(effect.request);
      return true;
    case 'dragOut':
      await deps.panel.dragOut(effect.files);
      return true;
    case 'airDrop':
      await deps.airDrop(effect.files);
      return true;
    case 'beep':
      deps.beep();
      return true;
    case 'sound':
      deps.sound(effect.sound);
      return true;
    case 'menuBarNote':
      deps.menuBarNote(effect.text);
      return true;
    case 'openWindow':
      deps.openWindow(effect.window);
      return true;
    default: {
      // Every effect is carried out above; a new one must be added here.
      const unknown: never = effect;
      throw new Error(`Not an effect: ${JSON.stringify(unknown)}`);
    }
  }
}

/**
 * Makes the screen's executor: it carries out effects in order, each once
 * the one before has finished, and stops at the first that fails, whose
 * error is the call's. It answers what the last one did.
 */
export function createExecutor(
  deps: ExecutorDeps,
): (effects: Effect[]) => Promise<boolean> {
  return async (effects) => {
    let answer = true;
    for (const effect of effects) answer = await carryOutOne(effect, deps);
    return answer;
  };
}
