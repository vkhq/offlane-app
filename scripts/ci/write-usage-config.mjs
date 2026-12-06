// SPDX-License-Identifier: GPL-3.0-or-later
// Writes build/usage.json, which tells a built Offlane where anonymous usage
// data goes once the person has turned sharing on: a Google Analytics
// measurement id and its API secret. Forge copies the file into the app
// (Contents/Resources/usage.json) before signing, so the signature seals
// it. Neither value is ever in this repository: the build workflow hands
// them over in the environment, and a build without them (a local one, a
// fork's) has no file and so never sends anything.
//
//   node scripts/ci/write-usage-config.mjs
//
// It reads:
//
// - SIGN: `true` for a signed build, which is the only kind that gets the
//   real property;
// - GA_MEASUREMENT_ID and GA_API_SECRET: the real property's, used by a
//   signed build;
// - GA_DEV_MEASUREMENT_ID and GA_DEV_API_SECRET: a development property's,
//   used by an unsigned build, so its events stay out of the real numbers.
//
// A pair that isn't there means no file, and a file left by an earlier run
// is removed, so one build's values never travel in another. Half a pair,
// or a value of the wrong shape, stops the build. Nothing here prints a
// value, in a message or an error: only the names of the variables.
// Runs with Node alone: it imports nothing outside Node.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Where the file is written, from the repository's root. Forge looks for
 *  it at the same place (src/build/usageConfig.ts). */
export const USAGE_CONFIG = path.join('build', 'usage.json');

/** A measurement id of a web data stream: `G-` and capitals or digits. */
const MEASUREMENT_ID = /^G-[A-Z0-9]{4,20}$/;
/** An API secret as Google Analytics makes them. It travels in a URL's
 *  query, so nothing that would need escaping there gets through. */
const API_SECRET = /^[A-Za-z0-9_-]{8,100}$/;

/** A variable's value without the spaces or line end a pasted secret often
 *  carries, or '' when it isn't set. */
const valueOf = (env, name) => (env[name] ?? '').trim();

/**
 * What usage.json should hold for this build, or null when the build gets
 * none. A signed build takes the real property and nothing else: it never
 * falls back to the development one, which would mix a release's events
 * into the wrong property. Errors name variables, never their values.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{ v: 1, measurementId: string, apiSecret: string, env: 'prod' | 'dev' } | null}
 */
export const usageConfigFrom = (env) => {
  const signed = env.SIGN === 'true';
  const idName = signed ? 'GA_MEASUREMENT_ID' : 'GA_DEV_MEASUREMENT_ID';
  const secretName = signed ? 'GA_API_SECRET' : 'GA_DEV_API_SECRET';
  const measurementId = valueOf(env, idName);
  const apiSecret = valueOf(env, secretName);
  if (!measurementId && !apiSecret) return null;
  if (!measurementId || !apiSecret) {
    throw new Error(
      `${measurementId ? secretName : idName} isn't set, but ${measurementId ? idName : secretName} is: set both, or neither.`,
    );
  }
  if (!MEASUREMENT_ID.test(measurementId)) {
    throw new Error(
      `${idName} isn't a measurement id: it should look like G-XXXXXXXXXX.`,
    );
  }
  if (!API_SECRET.test(apiSecret)) {
    throw new Error(
      `${secretName} isn't an API secret: letters, digits, - and _ only.`,
    );
  }
  return { v: 1, measurementId, apiSecret, env: signed ? 'prod' : 'dev' };
};

/**
 * Writes the file under `root`, or removes it when this build gets none.
 * Answers which kind was written (`prod` or `dev`), or null for none. A
 * refused value leaves no file either.
 *
 * @param {Record<string, string | undefined>} env
 * @param {string} [root]
 * @returns {'prod' | 'dev' | null}
 */
export const writeUsageConfig = (env, root = '.') => {
  const file = path.join(root, USAGE_CONFIG);
  rmSync(file, { force: true });
  const config = usageConfigFrom(env);
  if (!config) return null;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config)}\n`);
  return config.env;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const kind = writeUsageConfig(process.env);
    console.log(
      kind
        ? `Wrote ${USAGE_CONFIG} (${kind}).`
        : `No usage config for this build: ${USAGE_CONFIG} not written.`,
    );
  } catch (error) {
    // The message is one of those above, which hold no value.
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
