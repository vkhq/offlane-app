import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';

import type { ExternalToolId } from '../../shared/externalTools';
import type { IpcResult } from '../../shared/ipc';
import { LAUNCHER_IPC, type LauncherState } from '../../shared/launcher/types';
import type { ExternalTools } from '../engine/external';
import { type ActionDeps, runItem } from './actions';
import type { PanelControl } from './window';

export interface LauncherIpcDeps extends ActionDeps {
  panel: PanelControl;
  /** Programs the person installed (yt-dlp), and whether each is on. */
  externalTools: ExternalTools;
  /** What every URL of the launcher page starts with. */
  launcherOrigin: string;
}

/** For each program that can turn tools on, whether it is on now. */
const externalOn: Record<
  ExternalToolId,
  (status: ReturnType<ExternalTools['status']>) => boolean
> = {
  ytdlp: (status) => status.ytdlp.enabled,
};

/**
 * The launcher page's messages to main. As in ../ipc.ts, only the launcher
 * page may send them (checked by its URL), every request is answered with
 * an IpcResult and never throws across IPC, and every argument is checked
 * before use.
 */
export function registerLauncherIpc(deps: LauncherIpcDeps): void {
  const fromLauncher = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    (event.senderFrame?.url ?? '').startsWith(deps.launcherOrigin);

  /** A request the page awaits: answered with an IpcResult. */
  function handle<A extends unknown[], R>(
    channel: string,
    fn: (...args: A) => R | Promise<R>,
  ) {
    ipcMain.handle(
      channel,
      async (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ): Promise<IpcResult<Awaited<R>>> => {
        if (!fromLauncher(event)) {
          return { ok: false, error: { message: 'Forbidden' } };
        }
        try {
          return { ok: true, value: await fn(...(args as A)) };
        } catch (error) {
          return {
            ok: false,
            error: {
              message: error instanceof Error ? error.message : String(error),
            },
          };
        }
      },
    );
  }

  /** A one-way message: no answer, and anything not from the page ignored. */
  function on(channel: string, fn: (...args: unknown[]) => void) {
    ipcMain.on(channel, (event, ...args: unknown[]) => {
      if (!fromLauncher(event)) return;
      try {
        fn(...args);
      } catch (error) {
        console.error(`[launcher] ${channel} failed:`, error);
      }
    });
  }

  handle(LAUNCHER_IPC.hide, () => deps.panel.hide());
  // Runs the item the page picked, named only by its id (see actions.ts).
  handle(LAUNCHER_IPC.run, async (request: unknown) => {
    const itemId =
      request && typeof request === 'object' && 'itemId' in request
        ? request.itemId
        : undefined;
    await runItem(itemId, deps);
  });
  // Asked on every show: which hidden-until-enabled tools to list.
  handle(LAUNCHER_IPC.state, (): LauncherState => {
    const status = deps.externalTools.status();
    const ids = Object.keys(externalOn) as ExternalToolId[];
    return { enabledExternal: ids.filter((id) => externalOn[id](status)) };
  });
  // Sent as the page's height changes: up to once an animation frame.
  on(LAUNCHER_IPC.resize, (height) => deps.panel.resize(height));
  on(LAUNCHER_IPC.ready, () => deps.panel.ready());
}
