// The Viewer with words selected on the first page, zoomed in: the
// clear words lie over the printed ones, and the selection shows where
// they are. viewer-scan shows what pressing on a page that is only a
// picture says; the other viewer-* stories show pages without a
// selection.

import { useEffect } from 'react';

import { ViewerStory } from './viewer';

/** How long to wait for the first page's words to be laid. */
const WAIT = 5000;

export default function Story() {
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      const words = document.querySelectorAll('[data-word]');
      if (words.length < 2 && Date.now() - started < WAIT) return;
      clearInterval(timer);
      if (words.length < 2) return;
      // From the middle of the first word to the end of the second.
      const first = words[0].firstChild;
      const second = words[1].firstChild;
      if (!first || !second) return;
      const range = document.createRange();
      range.setStart(first, 2);
      range.setEnd(second, second.textContent?.length ?? 0);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return (
    <ViewerStory
      tokens={['text-3']}
      saved={{ zoom: 2, place: { page: 0, y: 0, x: 0.3 }, strip: false }}
    />
  );
}
