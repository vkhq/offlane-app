// What the Desk says above the work: a file that had to be repaired, and,
// once the window is come back to, that it changed on disk, with Reload.

import { DeskStory } from './desk';

// As if the person came back to the window soon after it opened: told a
// few times, as the file may still be opening the first time.
let told = 0;
const telling = setInterval(() => {
  window.dispatchEvent(new Event('focus'));
  if (++told >= 10) clearInterval(telling);
}, 200);

export default function Story() {
  return (
    <DeskStory
      tokens={['truncated']}
      patch={() => ({ onDisk: async () => 'changed' as const })}
    />
  );
}
