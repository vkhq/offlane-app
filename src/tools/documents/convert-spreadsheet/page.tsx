// SPDX-License-Identifier: GPL-3.0-or-later
import manifest from 'offlane-core/tools/documents/convert-spreadsheet/manifest';
import { options } from 'offlane-core/tools/documents/convert-spreadsheet/options';
import {
  SAME_FORMAT,
  SHEET_FORMAT_NAMES,
  TEXT_SHEET_FORMATS,
} from 'offlane-core/shared/sheets/formats';
import { acceptExtensions, awayFromOwn, drop, standardTool } from '../../ui';

/** The formats a sheet is most often made into first, as the launcher
 *  offers them, then the rest in the Format menu's order. */
const FIRST_FORMATS = ['CSV', 'Excel'];
const formatOrder = [
  ...FIRST_FORMATS,
  ...SHEET_FORMAT_NAMES.filter((format) => !FIRST_FORMATS.includes(format)),
];

export default standardTool({
  // The sheets it reads, by the extensions its manifest lists: a document
  // of another sort (a Word file, slides) is refused as it is dropped, with
  // where it could go instead, and JSON, which is no document, is taken by
  // its name.
  input: drop(
    'document',
    acceptExtensions(manifest.extensions ?? []),
    'Excel, OpenDocument, CSV, TSV and JSON',
  ),
  options,
  action: 'Convert',
  // How a workbook of several sheets comes out, as the core writes it: a
  // workbook keeps them all in one file, while CSV, TSV and JSON have room
  // for one, so each sheet is a file of its own, in a folder named after
  // the workbook.
  hints: {
    format: Object.fromEntries(
      SHEET_FORMAT_NAMES.map((format) => [
        format,
        TEXT_SHEET_FORMATS.includes(format)
          ? 'A file for each sheet'
          : 'Every sheet in one file',
      ]),
    ),
  },
  // Files already in the format chosen (Excel, for a workbook) start on
  // another, as making a file into what it is changes nothing worth
  // having. A format the person chose stays.
  fit: (names, values) => {
    const format = awayFromOwn(names, values.format, SAME_FORMAT, formatOrder);
    return format ? { format: format as typeof values.format } : null;
  },
});
