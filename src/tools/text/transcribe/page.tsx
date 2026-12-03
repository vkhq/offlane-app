import { drop, standardTool, useSpeechLanguageReason } from '../../ui';
import { options } from 'offlane-core/tools/text/transcribe/options';

export default standardTool({
  input: drop('audio', 'audio/*,video/*', 'MP3, M4A, WAV, MP4 and MOV', true),
  options,
  action: 'Transcribe',
  // A language still to come from Apple is offered for download first.
  useReason: (values) => useSpeechLanguageReason('transcribe', options, values),
});
