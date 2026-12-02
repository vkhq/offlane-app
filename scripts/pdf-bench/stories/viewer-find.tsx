// The Viewer finding words: Lease.pdf with ⌘F pressed and "page 1" typed,
// so pages 1, 10, 11 and 12 have finds, marked on the pages and by dots in
// the column of thumbnails, and the second is shown after ↵.

import { useEffect } from 'react';

import { ViewerStory } from './viewer';

/** How long to wait for the Viewer, and then for what is found. */
const WAIT = 5000;

/** Types into a field as a person would, so React hears it. */
function type(field: HTMLInputElement, text: string) {
  const set = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  set?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

export default function Story() {
  useEffect(() => {
    const started = Date.now();
    let step = 0;
    const timer = setInterval(() => {
      if (Date.now() - started > WAIT) clearInterval(timer);
      if (step === 0) {
        if (!document.querySelector('[aria-roledescription="pages"] img'))
          return;
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'f', metaKey: true }),
        );
        step = 1;
      } else if (step === 1) {
        const field = document.querySelector<HTMLInputElement>(
          'input[aria-label="Find"]',
        );
        if (!field) return;
        type(field, 'page 1');
        step = 2;
      } else if (step === 2) {
        const field = document.querySelector<HTMLInputElement>(
          'input[aria-label="Find"]',
        );
        if (!field?.parentElement?.textContent?.includes(' of ')) return;
        field.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );
        clearInterval(timer);
      }
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return <ViewerStory tokens={['text-12']} />;
}
