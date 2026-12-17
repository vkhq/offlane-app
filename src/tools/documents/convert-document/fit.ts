// SPDX-License-Identifier: GPL-3.0-or-later
// Which format Convert Document's page starts on for the files it is given,
// and how the core's note on a converted document is shown. Pure, so the
// unit tests run them as the page does.
import { PICTURES_BESIDE } from 'offlane-core/shared/documentFormats';
import {
  type DocumentFormat,
  FORMATS,
  FORMAT_NAMES,
  SAME_FORMAT,
} from 'offlane-core/tools/documents/convert-document/options';
import { awayFromOwn } from '../../../shared/fileDefaults';

/** The formats a document is most often made into first, as the launcher
 *  offers them, then the rest in the Format menu's order. */
const FIRST_FORMATS: readonly DocumentFormat[] = ['Word', 'Markdown'];
const formatOrder = [
  ...FIRST_FORMATS,
  ...FORMAT_NAMES.filter((format) => !FIRST_FORMATS.includes(format)),
];

/**
 * The format to start on in place of `format` when every file is already
 * in it (Word, for a .docx), as making a file into what it is changes
 * nothing worth having; null to keep it.
 */
export const formatFor = (
  names: readonly string[],
  format: string,
): DocumentFormat | null =>
  awayFromOwn(names, format, SAME_FORMAT, formatOrder) as DocumentFormat | null;

/**
 * What each format does with a document's pictures, beside its name in the
 * Format menu, as the core makes it: Word, EPUB, OpenDocument and RTF hold
 * them, HTML and Markdown have them in a folder beside the file, and plain
 * text has none.
 */
export function pictureHint(format: DocumentFormat): string {
  const made = FORMATS[format];
  if (made === 'txt') return 'Text only';
  return PICTURES_BESIDE.includes(made)
    ? 'Pictures in a folder beside it'
    : 'Pictures kept inside';
}

/**
 * The core's note on a converted document in lines, one for each thing it
 * says: what a page's design or LaTeX loses, and where an HTML or Markdown
 * file's pictures went are about different things, so they don't read as
 * one sentence. The core joins its sentences with a space, each ending in a
 * full stop; a full stop inside the quotes of a folder's name is part of
 * the name, not the end of a sentence. Only the folder's name is quoted, and
 * the name may hold quotes of its own, so it runs from the first opening
 * quote to the last closing one.
 */
export function documentNoteLines(note: string): string[] {
  const lines: string[] = [];
  let start = 0;
  const opens = note.indexOf('“');
  const closes = note.lastIndexOf('”');
  for (let at = 0; at < note.length; at += 1) {
    const quoted = opens !== -1 && opens < at && at < closes;
    if (note[at] === '.' && !quoted && note[at + 1] === ' ') {
      lines.push(note.slice(start, at + 1).trim());
      start = at + 2;
    }
  }
  lines.push(note.slice(start).trim());
  return lines.filter(Boolean);
}
