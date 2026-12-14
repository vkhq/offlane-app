// SPDX-License-Identifier: GPL-3.0-or-later
// Fetches the files scripts/install-build.sh needs out of a build's artifact
// without downloading the rest of it: build-info.json, the Offlane zip and
// the zip's .sha256. The artifact also holds the disk image, which is as
// large as the zip and isn't used to install, so this halves the download.
//
//   node scripts/fetch-build-files.mjs <owner/repo> <artifact id> <folder>
//
// GitHub serves an artifact as one zip file, from storage that answers
// range requests. So the end of that file is read for its list of entries,
// and then only the wanted entries' bytes are fetched and unpacked. Each
// file is checked against the size and CRC-32 the list gives; the caller
// still checks the zip's SHA-256.
//
// It exits 1 with the reason on stderr when it can't do this (storage that
// ignores ranges, an entry packed in a way it doesn't read), and the caller
// then downloads the whole artifact as before. It writes only new files in
// the folder, which must exist.
//
// The GitHub CLI's token is sent to GitHub's API only, never to the storage
// it redirects to: the redirect is read, not followed. OFFLANE_BUILD_API
// can name an API on this computer instead (http://127.0.0.1:<port>), which
// the tests use to serve a fake artifact; no other address is taken, so the
// token can't be sent elsewhere. Runs with Node alone: it imports nothing
// outside Node.
import { execFileSync } from 'node:child_process';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const END = 0x06054b50;
const END64 = 0x06064b50;
const END64_LOCATOR = 0x07064b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;
const MAX16 = 0xffff;
const GITHUB_API = 'https://api.github.com';
const LOCAL_API = /^http:\/\/(127\.0\.0\.1|localhost)(:[0-9]+)?$/;

/** The end of the file read first: the end-of-directory record (22 bytes),
 *  the longest comment it can have and the zip64 locator before it. */
const TAIL = 22 + MAX16 + 20;

/** Which of the artifact's files are wanted: the one Offlane zip, its
 *  .sha256 and build-info.json. The names are matched exactly, so none can
 *  name a path outside the folder. */
export const wantedNames = (/** @type {string[]} */ names) => {
  const zips = names.filter((n) => /^Offlane-[A-Za-z0-9._-]+\.zip$/.test(n));
  if (zips.length !== 1) {
    throw new Error(`the artifact holds ${zips.length} Offlane zips, not one`);
  }
  const wanted = [zips[0], `${zips[0]}.sha256`, 'build-info.json'];
  for (const name of wanted) {
    if (!names.includes(name)) throw new Error(`the artifact holds no ${name}`);
  }
  return wanted;
};

/** Where the list of entries is, from the end of the file. `tail` is the
 *  file's last bytes. A zip64 file says where its larger record is
 *  instead, which is read next. */
export const findDirectory = (/** @type {Buffer} */ tail) => {
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) !== END) continue;
    const count = tail.readUInt16LE(i + 10);
    const size = tail.readUInt32LE(i + 12);
    const offset = tail.readUInt32LE(i + 16);
    if (count !== MAX16 && size !== MAX32 && offset !== MAX32) {
      return { size, offset };
    }
    const locator = i - 20;
    if (locator < 0 || tail.readUInt32LE(locator) !== END64_LOCATOR) {
      throw new Error('the artifact is a zip64 file without its locator');
    }
    return { zip64At: Number(tail.readBigUInt64LE(locator + 8)) };
  }
  throw new Error("the artifact's list of files wasn't found");
};

/** The size and place of the list of entries, from a zip64 record. */
export const readZip64End = (/** @type {Buffer} */ record) => {
  if (record.length < 56 || record.readUInt32LE(0) !== END64) {
    throw new Error("the artifact's zip64 record wasn't where it said");
  }
  return {
    size: Number(record.readBigUInt64LE(40)),
    offset: Number(record.readBigUInt64LE(48)),
  };
};

/**
 * @typedef {{ name: string, method: number, flags: number, crc: number,
 *   compressed: number, size: number, offset: number }} Entry
 */

/** The entries the list of files holds. Sizes and offsets too large for
 *  32 bits are read from the entry's zip64 field. */
export const readEntries = (/** @type {Buffer} */ list) => {
  /** @type {Entry[]} */
  const entries = [];
  let p = 0;
  while (p + 46 <= list.length && list.readUInt32LE(p) === ENTRY) {
    const nameLength = list.readUInt16LE(p + 28);
    const extraLength = list.readUInt16LE(p + 30);
    const commentLength = list.readUInt16LE(p + 32);
    const nameEnd = p + 46 + nameLength;
    if (nameEnd + extraLength > list.length) break;
    let size = list.readUInt32LE(p + 24);
    let compressed = list.readUInt32LE(p + 20);
    let offset = list.readUInt32LE(p + 42);
    const extra = list.subarray(nameEnd, nameEnd + extraLength);
    for (let q = 0; q + 4 <= extra.length; q += 4 + extra.readUInt16LE(q + 2)) {
      if (extra.readUInt16LE(q) !== 1) continue;
      let r = q + 4;
      const next = () => {
        const value = Number(extra.readBigUInt64LE(r));
        r += 8;
        return value;
      };
      if (size === MAX32) size = next();
      if (compressed === MAX32) compressed = next();
      if (offset === MAX32) offset = next();
    }
    entries.push({
      name: list.toString('utf8', p + 46, nameEnd),
      flags: list.readUInt16LE(p + 8),
      method: list.readUInt16LE(p + 10),
      crc: list.readUInt32LE(p + 16),
      compressed,
      size,
      offset,
    });
    p = nameEnd + extraLength + commentLength;
  }
  return entries;
};

/** Counts the bytes going through and their CRC-32, where this Node can
 *  work one out. */
const counter = () => {
  let crc = 0;
  let bytes = 0;
  const canCrc = typeof zlib.crc32 === 'function';
  const stream = new Transform({
    transform(chunk, _encoding, done) {
      bytes += chunk.length;
      if (canCrc) crc = zlib.crc32(chunk, crc);
      done(null, chunk);
    },
  });
  return { stream, result: () => ({ bytes, crc: canCrc ? crc : null }) };
};

/**
 * Fetches the wanted files of the artifact into the folder.
 * @param {{ api: string, repo: string, artifact: string, token: string,
 *   folder: string, log?: (line: string) => void,
 *   fetchImpl?: typeof fetch }} options
 */
export const fetchBuildFiles = async ({
  api,
  repo,
  artifact,
  token,
  folder,
  log = () => {},
  fetchImpl = fetch,
}) => {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error(`${repo} isn't a repository name`);
  }
  if (!/^[0-9]+$/.test(artifact)) {
    throw new Error(`${artifact} isn't an artifact id`);
  }
  // Storage is reached over HTTPS only, unless the API itself is plain HTTP
  // on this computer, as in the tests.
  const local = LOCAL_API.test(api);
  const protocols = local ? ['http:', 'https:'] : ['https:'];

  // The storage address GitHub redirects to is good for a short while
  // only, so it is asked for afresh before each request.
  const storage = async () => {
    const response = await fetchImpl(
      `${api}/repos/${repo}/actions/artifacts/${artifact}/zip`,
      {
        redirect: 'manual',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      },
    );
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (response.status !== 302 || !location) {
      throw new Error(`GitHub answered ${response.status} for the artifact`);
    }
    const url = new URL(location);
    if (!protocols.includes(url.protocol)) {
      throw new Error(`the artifact is served over ${url.protocol}`);
    }
    return url.href;
  };

  /** Asks for bytes `from` to `to`, both included, and says how long the
   *  whole file is. Storage that sends anything else is given up on. */
  const range = async (
    /** @type {number} */ from,
    /** @type {number} */ to,
  ) => {
    const response = await fetchImpl(await storage(), {
      headers: { Range: `bytes=${from}-${to}` },
    });
    const sent = /^bytes ([0-9]+)-([0-9]+)\/([0-9]+)$/.exec(
      response.headers.get('content-range') ?? '',
    );
    if (response.status !== 206 || !sent || !response.body) {
      await response.body?.cancel();
      throw new Error(
        `the storage answered ${response.status} to a range request`,
      );
    }
    if (Number(sent[1]) !== from || Number(sent[2]) !== to) {
      await response.body.cancel();
      throw new Error('the storage sent other bytes than those asked for');
    }
    return { response, total: Number(sent[3]) };
  };

  const bytes = async (
    /** @type {number} */ from,
    /** @type {number} */ to,
  ) => {
    const { response } = await range(from, to);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length !== to - from + 1) {
      throw new Error("part of the artifact didn't come whole");
    }
    return buffer;
  };

  // The first byte says how long the file is. A range counted from the end
  // (bytes=-N) would save this request, but not all storage takes one.
  const { response: first, total } = await range(0, 0);
  await first.body?.cancel();
  if (total < 22) throw new Error('the artifact is too short to be a zip');
  const tailStart = Math.max(0, total - TAIL);
  const tail = await bytes(tailStart, total - 1);
  let where = findDirectory(tail);
  if ('zip64At' in where) {
    where = readZip64End(await bytes(where.zip64At, where.zip64At + 55));
  }
  const { size, offset } = /** @type {{ size: number, offset: number }} */ (
    where
  );
  if (size === 0 || offset + size > total) {
    throw new Error("the artifact's list of files isn't inside it");
  }
  const list =
    offset >= tailStart
      ? tail.subarray(offset - tailStart, offset - tailStart + size)
      : await bytes(offset, offset + size - 1);
  const entries = readEntries(list);
  const wanted = wantedNames(entries.map((e) => e.name));

  for (const name of wanted) {
    const entry = /** @type {Entry} */ (entries.find((e) => e.name === name));
    if (entry.flags & 1) throw new Error(`${name} is encrypted`);
    if (entry.method !== 0 && entry.method !== 8) {
      throw new Error(`${name} is packed with method ${entry.method}`);
    }
    const header = await bytes(entry.offset, entry.offset + 29);
    if (header.length !== 30 || header.readUInt32LE(0) !== LOCAL) {
      throw new Error(`${name} isn't where the list of files says`);
    }
    const start =
      entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (start + entry.compressed > total) {
      throw new Error(`${name} runs past the end of the artifact`);
    }
    log(`Fetching ${name} (${(entry.size / 1024 / 1024).toFixed(1)} MB)…`);
    const target = path.join(folder, name);
    const count = counter();
    // 'wx': a file already there is never written over. It is opened before
    // the bytes are asked for, so that is known first.
    const out = (await open(target, 'wx')).createWriteStream();
    /** @type {Readable} */
    let body;
    try {
      body =
        entry.compressed === 0
          ? Readable.from([])
          : Readable.fromWeb(
              /** @type {import('node:stream/web').ReadableStream} */ (
                (await range(start, start + entry.compressed - 1)).response.body
              ),
            );
    } catch (error) {
      out.destroy();
      throw error;
    }
    // An empty entry has nothing to inflate; its size is checked below.
    await (entry.method === 8 && entry.compressed > 0
      ? pipeline(body, zlib.createInflateRaw(), count.stream, out)
      : pipeline(body, count.stream, out));
    const got = count.result();
    if (
      got.bytes !== entry.size ||
      (got.crc !== null && got.crc !== entry.crc)
    ) {
      throw new Error(`${name} didn't come whole`);
    }
  }
  return wanted;
};

const main = async () => {
  const [repo, artifact, folder] = process.argv.slice(2);
  if (!repo || !artifact || !folder) {
    throw new Error(
      'Usage: fetch-build-files.mjs <owner/repo> <artifact id> <folder>',
    );
  }
  const api = process.env.OFFLANE_BUILD_API || GITHUB_API;
  if (api !== GITHUB_API && !LOCAL_API.test(api)) {
    throw new Error('OFFLANE_BUILD_API must be an address on this computer');
  }
  const token = execFileSync('gh', ['auth', 'token'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  if (!token) throw new Error('the GitHub CLI gave no token');
  await fetchBuildFiles({
    api,
    repo,
    artifact,
    token,
    folder,
    log: (line) => console.log(line),
  });
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((/** @type {Error} */ error) => {
    console.error(`Couldn't fetch the zip alone: ${error.message}.`);
    process.exit(1);
  });
}
