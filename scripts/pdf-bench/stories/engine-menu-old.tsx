// Transcribe's Engine menu on a Mac too old for macOS's engine, with
// Whisper Base downloaded: macOS is greyed, saying what it needs, and the
// tool runs on Whisper Base without being asked.

import Transcribe from '../../../src/tools/text/transcribe/page';
import { EngineStory, transcribeTool } from './engine-menu';
import { madeUpMac } from './mac-reason';

export default function EngineMenuOld() {
  return (
    <EngineStory
      tool={transcribeTool}
      Page={Transcribe}
      area="speech"
      state={madeUpMac((c) => {
        c.macos = '15.5';
        c.speech.available = false;
        c.speech.languages = [];
        c.speech.installed = [];
      })}
      installed={['whisper-cpp', 'whisper-base']}
    />
  );
}
