// Sign PDF with its signature picked up and held over the line after
// "Signature:", where it snaps and the line glows (see sign-pdf).
import { SignStory } from './sign-pdf';

export default function SignPdfCarry() {
  return <SignStory carry />;
}
