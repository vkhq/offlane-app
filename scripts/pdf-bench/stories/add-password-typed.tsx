// Add Password filled in: a fair password, its repeat not yet the same,
// and the limits open with printing turned off.

import { AddPasswordStory } from './add-password';

export default function Story() {
  return (
    <AddPasswordStory
      typed={['harbour7s', 'harbour8']}
      more
      limits={{ print: false, copy: true, edit: true }}
    />
  );
}
