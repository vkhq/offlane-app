// The Viewer asking before a web link opens: Links.pdf's link to a web
// page clicked, the address shown in full, and Open Link or Cancel. The
// link to page 3 and the email link are on the same page; the script link
// isn't told to the page at all, so it can't be clicked.

import { useEffect } from 'react';

import { ViewerStory } from './viewer';

/** How long to wait for the page's links. */
const WAIT = 5000;

export default function Story() {
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      const link = document.querySelector<HTMLButtonElement>(
        'button[aria-label^="Link to"]',
      );
      if (!link && Date.now() - started < WAIT) return;
      clearInterval(timer);
      link?.click();
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return (
    <ViewerStory
      tokens={['with-links']}
      saved={{ zoom: 'width', place: { page: 0, y: 0, x: 0.5 }, strip: true }}
    />
  );
}
