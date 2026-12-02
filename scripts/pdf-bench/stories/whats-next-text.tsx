// Extract Text run once on a picture, with its What's Next? list open: the
// text it saved leads on to Translate and Summarize first, then to what
// takes any file. The bench has no tool pages, so every tool in the list
// says it opens in a new tab, and the groups are named by their ids.

import { useEffect, useState } from 'react';

import {
  Files,
  Languages,
  TextQuote,
} from '../../../src/renderer/components/icons';
import { ExtractTextStory } from './extract-text';

const others = [
  {
    id: 'batch-rename',
    name: 'Batch Rename',
    description: 'Rename many files at once.',
    icon: Files,
    group: 'files',
    accepts: ['file'],
  },
  {
    id: 'summarize',
    name: 'Summarize',
    description: 'Get the key points of a long document.',
    icon: TextQuote,
    group: 'text',
    accepts: ['pdf'],
    readsText: true,
  },
  {
    id: 'translate',
    name: 'Translate',
    description: 'Translate documents into another language.',
    icon: Languages,
    group: 'text',
    accepts: ['pdf'],
    readsText: true,
  },
];

/** Opens the What's Next? list once the run's result shows it, at the
 *  top of the window, so the list has room below it. */
function useOpenNext() {
  useEffect(() => {
    const timer = setInterval(() => {
      const button = [...document.querySelectorAll('button')].find((one) =>
        one.textContent?.startsWith('What’s next?'),
      );
      if (!button) return;
      clearInterval(timer);
      // Brought into view first: the list closes when the page moves.
      button.scrollIntoView({ block: 'start' });
      setTimeout(() => button.click(), 400);
    }, 50);
    return () => clearInterval(timer);
  }, []);
}

export default function Story() {
  // Listed before the page asks which tools are ready.
  useState(() => {
    const list = ((globalThis as { benchTools?: unknown[] }).benchTools ??= []);
    list.push(...others);
    return null;
  });
  useOpenNext();
  return (
    <ExtractTextStory
      markdown={false}
      alsoReady={others.map((tool) => tool.id)}
    />
  );
}
