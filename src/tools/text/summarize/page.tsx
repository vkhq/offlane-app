import { DOCUMENT_EXTENSIONS } from 'offlane-core/shared/text/detect';
import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/text/summarize/options';

export default standardTool({
  // Documents, PDFs and transcripts, as files: a link would have to be
  // downloaded first.
  input: drop(
    'file',
    DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`).join(','),
    'TXT, Markdown, SRT, VTT, Word, RTF, HTML and PDF',
    false,
  ),
  options,
  action: 'Summarize',
});
