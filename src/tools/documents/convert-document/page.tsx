// SPDX-License-Identifier: GPL-3.0-or-later
import manifest from 'offlane-core/tools/documents/convert-document/manifest';
import {
  FORMAT_NAMES,
  options,
} from 'offlane-core/tools/documents/convert-document/options';
import { acceptExtensions, drop, standardTool } from '../../ui';
import { documentNoteLines, formatFor, pictureHint } from './fit';

export default standardTool({
  // The documents the document converter reads, by the extensions its
  // manifest lists: a document of another sort (a PDF, a spreadsheet) is
  // refused as it is dropped, with where it could go instead, rather than
  // failing once run.
  input: drop(
    'document',
    acceptExtensions(manifest.extensions ?? []),
    'Word, Markdown, HTML, EPUB, text, OpenDocument, RTF and more',
  ),
  // Its Engine option is the document converter, which is downloaded: the
  // page offers it, with its size, maker and licence, before anything is
  // fetched, as every downloaded engine's.
  options,
  action: 'Convert',
  // Where a document's pictures go in each format, as the core makes it,
  // so the choice says what comes with it before it is run.
  hints: {
    format: Object.fromEntries(
      FORMAT_NAMES.map((format) => [format, pictureHint(format)]),
    ),
  },
  // Files already in the format chosen (Word, for a .docx) start on
  // another, as making a file into what it is changes nothing worth
  // having. A format the person chose stays.
  fit: (names, values) => {
    const format = formatFor(names, values.format);
    return format ? { format } : null;
  },
  // What couldn't come with it (a page's design, LaTeX typeset) and where
  // its pictures went are each a line of their own on the result.
  noteLines: documentNoteLines,
});
