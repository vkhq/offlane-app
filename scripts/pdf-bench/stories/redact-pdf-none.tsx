// Redact PDF on Lease.pdf with nothing marked yet (see redact-pdf).
import { RedactStory } from './redact-pdf';

export default function RedactPdfNone() {
  return <RedactStory token="text-12" />;
}
