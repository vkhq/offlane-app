import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { RAW_EXTENSIONS } from 'offlane-core/shared/images/raw';
import { splitByKind } from '../../shared/acceptFiles';
import {
  IMAGE_ACCEPT,
  isPictureFile,
  showsPicture,
  withRawFiles,
} from '../../shared/pictureFiles';
import { dropImages } from '../../renderer/toolkit/inputs';

const name = (item: { name: string }) => item.name;

describe('camera RAW files in the image tools', () => {
  test('the drop filter takes RAW files by name, in any case, with no type', () => {
    const given = [
      { name: 'IMG_0001.CR3', type: '' },
      { name: 'drone.dng', type: '' },
      { name: 'DSC_1234.Nef', type: 'image/x-nikon-nef' },
      { name: 'notes.pdf', type: 'application/pdf' },
      { name: 'song.mp3', type: 'audio/mpeg' },
    ];
    assert.deepEqual(splitByKind(given, name, ['image']), {
      accepted: given.slice(0, 3),
      refused: given.slice(3),
    });
  });

  test('the file picker offers every RAW ending beside every image type', () => {
    const parts = IMAGE_ACCEPT.split(',');
    assert.equal(parts[0], 'image/*');
    for (const ending of RAW_EXTENSIONS)
      assert.ok(parts.includes(`.${ending}`));
    assert.equal(
      withRawFiles('image/*,application/pdf').split(',').slice(0, 2).join(','),
      'image/*,application/pdf',
    );
  });

  test('the image tools take them, and say so', () => {
    const input = dropImages();
    assert.equal(input.accept, IMAGE_ACCEPT);
    assert.equal(input.formats, 'JPEG, PNG, WebP, HEIC, TIFF and camera RAW');
  });

  test('a picture chosen is one by its type or, without one, its name', () => {
    assert.ok(isPictureFile({ name: 'logo.png', type: 'image/png' }));
    assert.ok(isPictureFile({ name: 'IMG_0001.CR3', type: '' }));
    assert.ok(
      isPictureFile({ name: 'shot.ARW', type: 'application/octet-stream' }),
    );
    assert.ok(!isPictureFile({ name: 'notes.txt', type: 'text/plain' }));
    assert.ok(!isPictureFile({ name: 'file', type: '' }));
  });

  test('a RAW file shows its icon, as a HEIC file does; others their picture', () => {
    assert.ok(!showsPicture('IMG_0001.CR3'));
    assert.ok(!showsPicture('drone.dng'));
    assert.ok(showsPicture('photo.jpg'));
    assert.ok(showsPicture('scan.tiff'));
    assert.ok(showsPicture('clip.mov'));
  });
});
