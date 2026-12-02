// The Viewer's column showing a PDF's bookmarks: Bookmarks.pdf, with its
// two parts open and the one the view is in marked. The column's switch
// is at its top, as it is for any PDF with bookmarks.

import { useEffect } from 'react';

import { ViewerStory } from './viewer';

/** How long to wait for the column's switch. */
const WAIT = 5000;

export default function Story() {
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      const tab = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
      ].find((each) => each.textContent === 'Bookmarks');
      if (!tab && Date.now() - started < WAIT) return;
      clearInterval(timer);
      tab?.click();
      // Its parts opened, as a person would with →.
      setTimeout(() => {
        for (const row of document.querySelectorAll<HTMLElement>(
          '[role="treeitem"][aria-expanded="false"] button',
        ))
          row.click();
      }, 100);
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return <ViewerStory tokens={['with-outline']} />;
}
