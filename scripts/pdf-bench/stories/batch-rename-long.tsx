// Batch Rename's list with a thousand photos, numbered with Name and Index:
// only the rows in view are drawn, so it scrolls and types as a short one.

import { RenameStory } from './batch-rename';

const names = Array.from(
  { length: 1000 },
  (_, index) => `IMG_${String(4000 + index).padStart(4, '0')}.HEIC`,
);

export default function Story() {
  return (
    <RenameStory
      names={names}
      values={{
        mode: 'Format',
        format: 'Name and Index',
        name: 'Holiday ',
        where: 'After Name',
        startAt: 1,
      }}
    />
  );
}
