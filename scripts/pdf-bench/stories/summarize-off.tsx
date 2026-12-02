// Summarize on a Mac with Apple Intelligence turned off: the card in the
// button's place says so and offers its settings.

import { madeUpMac } from './mac-reason';
import { SummarizeStory } from './summarize';

export default function SummarizeOff() {
  return (
    <SummarizeStory
      run={false}
      state={madeUpMac((capabilities) => {
        capabilities.model.availability = 'not-enabled';
      })}
    />
  );
}
