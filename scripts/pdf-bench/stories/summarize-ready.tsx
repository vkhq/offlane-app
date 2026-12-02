// Summarize with a report added, before it is run: Engine, Length and Style
// in the bar, and the button. See summarize for the run and its result.

import { SummarizeStory } from './summarize';

export default function SummarizeReady() {
  return <SummarizeStory run={false} />;
}
