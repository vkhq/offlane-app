// A scanned page in the Viewer, pressed on as someone would to select its
// text: it says the page is a picture, so there is nothing to select.

import { useEffect } from 'react';

import { ViewerStory } from './viewer';

/** How long to keep pressing until the page's words have been read. */
const WAIT = 5000;

export default function Story() {
  useEffect(() => {
    const started = Date.now();
    // A press before the page's words are read says nothing, so it is
    // made again until the page answers.
    const timer = setInterval(() => {
      const page = document.querySelector(
        '[aria-roledescription="pages"] [role="group"]',
      );
      const said = page?.querySelector('[role="status"]')?.textContent;
      if (said || Date.now() - started > WAIT) {
        clearInterval(timer);
        return;
      }
      page
        ?.querySelector(':scope > div:not([role])')
        ?.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, button: 0 }),
        );
    }, 200);
    return () => clearInterval(timer);
  }, []);
  return <ViewerStory tokens={['scan-3']} />;
}
