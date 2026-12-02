// Extract Text run on a PDF: the PDF in place of a picture, the Password
// option for a locked one, and the note under the text saying which pages
// were read from their own text and which were recognized.
import { ExtractTextStory } from './extract-text';

export default function ExtractTextPdf() {
  return <ExtractTextStory markdown={false} pdf />;
}
