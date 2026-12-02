// Extract Text saving a searchable copy of a scanned PDF: Format set to
// Searchable PDF, so Keep Line Breaks is gone from the bar, and the result
// a PDF, with the note saying how many pages were made searchable.
import { ExtractTextStory } from './extract-text';

export default function ExtractTextSearchable() {
  return <ExtractTextStory markdown={false} searchable />;
}
