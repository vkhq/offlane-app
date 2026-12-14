// SPDX-License-Identifier: GPL-3.0-or-later
// Checks that every toolkit file the core will download is published where
// it says, at the size it says: the app ships no toolkits, so a build whose
// core points at a missing or replaced release would only fail on a
// person's Mac. Reads the core's own list from a checkout of the core at the
// version the app is built with.
//
//   npx tsx scripts/ci/check-toolkit-downloads.mts <offlane-core checkout>
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type PartFile = { name: string; size: number; pieces?: string[] };
type Part = { id: string; release: string; files: PartFile[] };

const checkout = path.resolve(process.argv[2] ?? '../offlane-core');
const load = (file: string) =>
  import(pathToFileURL(path.join(checkout, file)).href);

const { publishedParts } = (await load('src/toolkits/publishedParts.ts')) as {
  publishedParts: readonly Part[];
};
const { releaseUrl } = (await load('src/toolkits/parts.ts')) as {
  releaseUrl: (release: string, name: string) => string;
};

/** Each URL to check, and the size it must have (null: a piece, whose
 *  own size the list doesn't give). */
const wanted = publishedParts.flatMap((part) =>
  part.files.flatMap((file) =>
    file.pieces
      ? file.pieces.map((piece) => ({
          part: part.id,
          url: releaseUrl(part.release, piece),
          size: null as number | null,
        }))
      : [
          {
            part: part.id,
            url: releaseUrl(part.release, file.name),
            size: file.size,
          },
        ],
  ),
);

async function sizeOf(url: string): Promise<number | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { method: 'HEAD', redirect: 'follow' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const length = response.headers.get('content-length');
      return length === null ? null : Number(length);
    } catch (error) {
      // GitHub is sometimes busy for a while: up to a minute in all, as a
      // release waits on this.
      if (attempt >= 6) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, 2000 * 2 ** (attempt - 1)),
      );
    }
  }
}

const problems: string[] = [];
let next = 0;
async function worker() {
  while (next < wanted.length) {
    const item = wanted[next++];
    try {
      const size = await sizeOf(item.url);
      if (item.size !== null && size !== null && size !== item.size) {
        problems.push(
          `${item.part}: ${item.url} is ${size} bytes, not ${item.size}`,
        );
      }
    } catch (error) {
      problems.push(`${item.part}: ${item.url}: ${String(error)}`);
    }
  }
}
await Promise.all(Array.from({ length: 8 }, worker));

if (problems.length > 0) {
  console.error(
    `${problems.length} of ${wanted.length} toolkit downloads are wrong:`,
  );
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(
  `All ${wanted.length} toolkit downloads of ${publishedParts.length} parts are published.`,
);
