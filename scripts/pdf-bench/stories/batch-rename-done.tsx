// Batch Rename once it has run: the list kept as the record of what was
// done, and the run's card saying how many were renamed, with Undo.
// batch-rename shows the list before it is run.

import { RenameStory } from './batch-rename';

export default function Story() {
  return (
    <RenameStory
      names={[
        'IMG_0412.HEIC',
        'IMG_0413.HEIC',
        'notes.txt',
        'IMG_0414.HEIC',
        'IMG_0415 copy.HEIC',
        'IMG_0416.HEIC',
        'IMG_0417.HEIC',
        'IMG_0418.MOV',
        'IMG_0419.HEIC',
        'IMG_0420.HEIC',
        'img_0420.heic',
        'IMG_ Exports/',
      ]}
      others={['Holiday0416.HEIC']}
      values={{ mode: 'Replace Text', find: 'IMG_', replaceWith: 'Holiday' }}
      job={{
        id: '00000000-0000-4000-8000-000000000412',
        toolId: 'batch-rename',
        input: 'IMG_0412.HEIC and 11 more',
        status: 'done',
        progress: 100,
        outputs: [],
        note: '1 left as it was',
        createdAt: Date.UTC(2026, 6, 14, 9, 31),
        renamed: 11,
        canUndo: true,
      }}
    />
  );
}
