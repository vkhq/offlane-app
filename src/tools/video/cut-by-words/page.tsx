import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/video/cut-by-words/options';
import { cutsProblem } from '../../../shared/cutWordsPage';
import { WordsEditor } from './WordsEditor';

export default standardTool({
  // A talk or a podcast is cut alike: videos and sound files.
  input: drop(
    'video',
    'video/*,audio/*',
    'MP4, MOV, MP3, M4A, WAV and other video and sound files',
  ),
  options,
  action: 'Cut by Words',
  // The player and, beside it, the transcript to strike words out of, one
  // file at a time.
  editor: WordsEditor,
  // Held, in the core's own words, until what is struck out can be cut.
  blocked: (values) => cutsProblem(values.cuts),
});
