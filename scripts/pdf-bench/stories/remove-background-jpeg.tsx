// Remove Background with JPEG chosen and nothing behind the subject: the
// button is held, saying why, and nothing is changed for the person.

import { RemoveBackgroundStory } from './remove-background';

export default function RemoveBackgroundJpeg() {
  return (
    <RemoveBackgroundStory
      values={{
        background: 'Transparent',
        colour: '#2f6feb',
        crop: false,
        format: 'JPEG',
      }}
    />
  );
}
