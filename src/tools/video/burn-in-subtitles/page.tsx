import { dropVideos, standardTool, useMacSpeechReason } from '../../ui';
import { options } from 'offlane-core/tools/video/burn-in-subtitles/options';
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
  // Heard from the video only where this Mac can transcribe, in a language
  // it has; one still to come from Apple is offered for download first.
  useReason: (values) =>
    useMacSpeechReason(values, values.subtitles === 'Transcribe'),
});
