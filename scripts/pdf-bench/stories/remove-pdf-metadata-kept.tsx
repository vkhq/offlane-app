// Remove PDF Metadata with the author and comments unticked, to be kept.

import { ALL_CHOSEN } from '../../../src/shared/pdf/metadata';
import { RemovePdfMetadataStory } from './remove-pdf-metadata';

export default function Story() {
  return (
    <RemovePdfMetadataStory
      choice={{ ...ALL_CHOSEN, author: false, comments: false }}
    />
  );
}
