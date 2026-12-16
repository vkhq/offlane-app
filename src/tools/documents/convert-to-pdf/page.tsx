// SPDX-License-Identifier: GPL-3.0-or-later
import manifest from 'offlane-core/tools/documents/convert-to-pdf/manifest';
import { options } from 'offlane-core/tools/documents/convert-to-pdf/options';
import { acceptExtensions, drop, standardTool } from '../../ui';

export default standardTool({
  // The documents it makes into PDFs, by the extensions its manifest lists:
  // a document of another sort (a notebook, a TeX file) is refused as it is
  // dropped, with where it could go instead, rather than failing once run.
  input: drop(
    'document',
    acceptExtensions(manifest.extensions ?? []),
    'Word, Excel, PowerPoint, OpenDocument, text, Markdown, HTML, EPUB and more',
  ),
  options,
  action: 'Convert',
});
