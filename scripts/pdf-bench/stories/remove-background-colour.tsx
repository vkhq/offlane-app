// Remove Background with Colour… chosen: the Colour option after it in
// the bar, and the preview over that colour, saved as JPEG, which a
// background allows. remove-background-jpeg shows JPEG refused without one.

import { RemoveBackgroundStory } from './remove-background';

export default function RemoveBackgroundColour() {
  return (
    <RemoveBackgroundStory
      values={{
        background: 'Colour…',
        colour: '#f2c94c',
        crop: false,
        format: 'JPEG',
      }}
    />
  );
}
