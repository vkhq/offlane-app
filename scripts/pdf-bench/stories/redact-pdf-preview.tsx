// Redact PDF showing its marks as the new file will be: black wherever
// anything is taken, "Zanzibar" whole (see redact-pdf).
import { RedactStory, marked } from './redact-pdf';

export default function RedactPdfPreview() {
  return <RedactStory state={{ ...marked, preview: true }} />;
}
