// Sign PDF typing in a line of text placed under the signature: the caret
// is in it, on the page, in the face and size it is saved in (see
// sign-pdf).
import { SignStory } from './sign-pdf';

export default function SignPdfTyping() {
  return <SignStory texts="typing" />;
}
