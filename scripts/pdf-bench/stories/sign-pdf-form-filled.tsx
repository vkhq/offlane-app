// Sign PDF on a form with some fields filled in: the needed e-mail typed,
// a size chosen and the tick box cleared, so the main button counts the
// fields filled in (see sign-pdf-form).
import { FormStory } from './sign-pdf-form';

export default function SignPdfFormFilled() {
  return <FormStory filled />;
}
