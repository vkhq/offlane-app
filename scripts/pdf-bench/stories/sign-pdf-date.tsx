// Sign PDF with a blue date after "Date:" and a line of text under the
// signature, the date chosen: the panel has its day, how it is written,
// its size and its colour (see sign-pdf).
import { SignStory } from './sign-pdf';

export default function SignPdfDate() {
  return <SignStory texts="date" />;
}
