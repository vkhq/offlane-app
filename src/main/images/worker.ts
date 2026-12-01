// The image worker: a utility process of its own, so a picture that crashes
// libvips, or takes all its memory, takes only this process with it, never
// the app. Main starts it on first use (see pool.ts) and sends one job at a
// time; everything it does is in work.ts. It checks every message, and
// answers only for the job it was given.
//
// Built as its own entry, image-worker.cjs, beside main's (see
// webpack.main.config.ts). Imports no Electron value: `process.parentPort`
// is how a utility process talks to main.
import sharp from 'sharp';

import { checkToWorker, type FromWorker } from './messages';
import { sipsImage } from './os-image';
import { plainError, processImage } from './work';

// Nothing is kept between pictures (each is read once), and two threads a
// picture leave the rest of the Mac free while a batch runs.
sharp.cache(false);
sharp.concurrency(2);

const port = process.parentPort;
const os = sipsImage();
let busy = false;

const send = (message: FromWorker) => port.postMessage(message);

port.on('message', (event) => {
  const message = checkToWorker(event.data);
  // Main sends one job at a time; anything else is ignored.
  if (!message || busy) return;
  busy = true;
  const { id, job } = message;
  processImage(job, {
    os,
    progress: (percent) =>
      send({
        type: 'progress',
        id,
        percent: Math.min(100, Math.max(0, percent)),
      }),
  })
    .then((result) => send({ type: 'done', id, result }))
    .catch((error: unknown) =>
      send({ type: 'failed', id, message: plainError(error) }),
    )
    .finally(() => {
      busy = false;
    });
});
