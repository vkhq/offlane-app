// Running a stage's files again with other values, from a result's card:
// Convert PDF's Convert to Word on a run refused as slides. Plain logic,
// no React, so the unit tests load it.
import type { SettingValue } from 'offlane-core/shared/tools';

/**
 * Runs a stage's files again with `patch` over its values, which it keeps,
 * as pressing its button would: Convert PDF's Convert to Word, on a run
 * refused as slides. Given to useResultHelp only while the stage can run
 * (null otherwise), and its earlier runs go as they would then: those
 * that all failed (see keptAsRunStarts).
 */
export type Rerun = (patch: Record<string, SettingValue>) => void;

/** Those of `patch` that are options `values` has: a tool's values are
 *  never given one it doesn't have. */
export const ownPatch = (
  values: Readonly<Record<string, unknown>>,
  patch: Record<string, SettingValue>,
): Record<string, SettingValue> =>
  Object.fromEntries(
    Object.entries(patch).filter(([key]) => Object.hasOwn(values, key)),
  );

/** `values` with `patch` over them (see ownPatch). */
export const withPatch = <V extends Record<string, SettingValue>>(
  values: V,
  patch: Record<string, SettingValue>,
): V => ({ ...values, ...ownPatch(values, patch) });
