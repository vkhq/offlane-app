import { DOCUMENT_EXTENSIONS } from 'offlane-core/shared/text/detect';
import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/text/translate/options';
import {
  sameLanguage,
  translateAction,
} from 'offlane-core/tools/text/translate/problems';

export default standardTool({
  // Documents and subtitles, as files: a link would have to be downloaded
  // first.
  input: drop(
    'file',
    DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`).join(','),
    'TXT, Markdown, SRT, VTT, Word, RTF, HTML and PDF',
    false,
  ),
  options,
  action: 'Translate',
  actionLabel: (values) => translateAction(values.to),
  blocked: (values) =>
    values.from && values.from === values.to ? sameLanguage(values.to) : null,
});
