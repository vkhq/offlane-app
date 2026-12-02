// Translate with a Markdown file added, before it is run: the button names
// the language under To. See translate for the run and its result.

import { TranslateStory } from './translate';

export default function TranslateReady() {
  return <TranslateStory run={false} />;
}
