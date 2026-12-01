// The PDF worker: a utility process of its own, so a PDF that crashes the
// engine, or takes all its memory, takes only this process with it, never
// the app. It loads the engine as it starts and tells main whether it can
// work; the work itself comes later.
//
// Built as its own entry, pdf-worker.cjs, beside main's (see
// webpack.main.config.ts). Imports no Electron value: `process.parentPort`
// is how a utility process talks to main.
import { loadEngine } from './engine';

/** What the worker says as it starts. */
export type WorkerStarted =
  | { type: 'ready' }
  | { type: 'unavailable'; message: string };

const port = process.parentPort;
const started = performance.now();

loadEngine()
  .then(() => {
    // Once per process, so starting a worker can be seen in the log.
    console.log(
      `PDF engine loaded in ${Math.round(performance.now() - started)} ms.`,
    );
    port?.postMessage({ type: 'ready' } satisfies WorkerStarted);
  })
  .catch((error: unknown) => {
    // Only the kind of failure: a loader's message can carry a path, with
    // the person's name in it.
    const kind =
      (error as { code?: unknown } | null)?.code ??
      (error instanceof Error ? error.name : 'unknown');
    console.error(`The PDF engine didn’t load (${String(kind)}).`);
    port?.postMessage({
      type: 'unavailable',
      message: 'Offlane’s PDF engine couldn’t start.',
    } satisfies WorkerStarted);
  });
