// SPDX-License-Identifier: GPL-3.0-or-later
import { options } from 'offlane-core/tools/documents/convert-pdf/options';
import type { ToolJob } from 'offlane-core/shared/tools';
import type { MediaRef } from 'offlane-core/shared/types';
import {
  LITTLE_TEXT,
  convertToWord,
  convertNoteLines,
  heldByScans,
  keepsScans,
  resultScanHelp,
  scanLeftOutNote,
  scansLeftOut,
} from '../../../shared/pdf/convertNotes';
import { type Rerun, dropPdfs, standardTool } from '../../ui';
import { BeforeConverting } from './BeforeConverting';
import {
  makeSearchableLabel,
  useMakeSearchable,
  useScanReadings,
} from './scans';

/** Convert is held while every PDF added is a scan it can't convert: the
 *  run would only fail. Make Searchable PDF is then the way on. Not known
 *  (undefined) while the PDFs are read, unless the format keeps scans. */
function useHeld(values: { format?: unknown }, files: readonly MediaRef[]) {
  const { reading, pdfs, count } = useScanReadings(files);
  const format = typeof values.format === 'string' ? values.format : '';
  if (reading && !keepsScans(format)) return undefined;
  return heldByScans(pdfs, count, format);
}

/** Convert runs on, and counts, only the PDFs it can convert: a scan read
 *  whole among them would only fail, so it is left out, which Before You
 *  Convert says. */
function useLeftOut(values: { format?: unknown }, files: readonly MediaRef[]) {
  const { pdfs, count } = useScanReadings(files);
  const format = typeof values.format === 'string' ? values.format : '';
  return scansLeftOut(pdfs, count, format).map((pdf) => pdf.key);
}

/** A result's card, for a PDF found to be a scan: that little text may
 *  have come through, unless the core's note says which pages are
 *  pictures, and Make Searchable PDF, which its note or its error names.
 *  A run refused as slides (a scan with a text layer, whose text the
 *  converter leaves out of them) offers Convert to Word instead, which
 *  runs the PDFs refused so again with Word, and only those. */
function useResultHelp(files: readonly MediaRef[], again: Rerun | null) {
  const { pdfs } = useScanReadings(files);
  const makeSearchable = useMakeSearchable();
  return (job: ToolJob) => {
    const toWord = convertToWord(job, again);
    if (toWord) return toWord;
    const found = resultScanHelp(job, pdfs);
    if (!found) return null;
    return {
      ...(found.warn === 'own' && { warning: LITTLE_TEXT }),
      ...(found.warn === 'core' && { warned: true }),
      action: {
        label: makeSearchableLabel(1),
        run: () => makeSearchable([found.reading]),
      },
    };
  };
}

export default standardTool({
  input: dropPdfs(),
  options,
  action: 'Convert',
  // What the format chosen keeps and loses, and which PDFs are scans, read
  // before the button, as the result can't show what it left out.
  preview: { label: 'Before You Convert', view: BeforeConverting },
  useHeld,
  useLeftOut,
  leftOutNote: scanLeftOutNote,
  useResultHelp,
  // A document made of a scan's text layer says so on a line of its own,
  // apart from what the format loses, so the two don't read as one.
  noteLines: convertNoteLines,
});
