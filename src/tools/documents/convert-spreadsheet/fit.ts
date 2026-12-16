// SPDX-License-Identifier: GPL-3.0-or-later
// Which format Convert Spreadsheet's page starts on for the files it is
// given. Pure, so the unit tests run it as the page does.
import {
  SAME_FORMAT,
  SHEET_FORMAT_NAMES,
  type SheetFormat,
} from 'offlane-core/shared/sheets/formats';
import { awayFromOwn } from '../../../shared/fileDefaults';

/** The formats a sheet is most often made into first, as the launcher
 *  offers them, then the rest in the Format menu's order. */
const FIRST_FORMATS: readonly SheetFormat[] = ['CSV', 'Excel'];
const formatOrder = [
  ...FIRST_FORMATS,
  ...SHEET_FORMAT_NAMES.filter((format) => !FIRST_FORMATS.includes(format)),
];

/**
 * The format to start on in place of `format` when every file is already
 * in it (Excel, for a workbook), as making a file into what it is changes
 * nothing worth having; null to keep it.
 */
export const formatFor = (
  names: readonly string[],
  format: string,
): SheetFormat | null =>
  awayFromOwn(names, format, SAME_FORMAT, formatOrder) as SheetFormat | null;
