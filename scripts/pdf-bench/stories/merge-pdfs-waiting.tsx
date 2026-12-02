// Merge PDFs with a locked file, unlocked on its own card, and a file that
// isn't a PDF, refused on its own while the others open; a range that
// can't be read says why under its field.

import { MergeStory } from './merge-pdfs';

export default function Story() {
  return (
    <MergeStory
      tokens={['text-12', 'locked', 'not-pdf', 'with-links']}
      values={{
        ranges: [{ name: 'Lease.pdf', size: 0, text: '2-40' }],
      }}
    />
  );
}
