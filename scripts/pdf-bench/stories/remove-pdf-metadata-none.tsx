// Remove PDF Metadata with a PDF that holds none: the card says so, and
// the main button says why it can't be pressed.

import { RemovePdfMetadataStory } from './remove-pdf-metadata';

export default function Story() {
  return <RemovePdfMetadataStory tokens={['text-3']} />;
}
