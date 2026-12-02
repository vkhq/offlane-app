// Sign PDF before any signature is kept or placed (see sign-pdf).
import { SignStory } from './sign-pdf';

export default function SignPdfNone() {
  return <SignStory none />;
}
