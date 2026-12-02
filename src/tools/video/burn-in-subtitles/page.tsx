import { dropVideos, standardTool } from '../../ui';
import { options } from './options';
import { SubtitlePreview } from './SubtitlePreview';

export default standardTool({
  input: dropVideos(),
  options,
  action: 'Burn In',
  // A frame of the first video with its subtitles, before the whole of it
  // is encoded.
  preview: { label: 'Subtitles Preview', view: SubtitlePreview },
  // Nothing to burn in until a file is chosen.
  blocked: (values) =>
    values.subtitles === 'From File' && !values.subtitleFile
      ? 'Choose a subtitle file first.'
      : null,
});
