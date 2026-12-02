// Remove PDF Metadata with three files: each line says how many of them
// hold it, and the one with nothing to remove isn't run on.

import { RemovePdfMetadataStory } from './remove-pdf-metadata';

export default function Story() {
  return (
    <RemovePdfMetadataStory
      tokens={['with-metadata', 'attachments', 'text-3']}
    />
  );
}
