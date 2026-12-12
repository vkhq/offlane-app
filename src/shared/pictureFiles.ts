// Which files the pages take as pictures, and which of them the pages can
// show a picture of. Camera RAW files are pictures to the image tools, but
// macOS gives many of them no image type, so they are told by their names,
// from the core's own list. No Electron, Node or React import, so the unit
// tests load it.
import { fileKindOf } from 'offlane-core/shared/fileKinds';
import { RAW_EXTENSIONS, isRawName } from 'offlane-core/shared/images/raw';
import type { FilePreview } from 'offlane-core/shared/types';

/** Camera RAW files' endings, as a file picker's filter takes them. */
const RAW_ACCEPT = RAW_EXTENSIONS.map((ending) => `.${ending}`).join(',');

/**
 * A file picker's filter, `accept`, that also lets camera RAW files be
 * chosen: "image/*" alone leaves out the RAW files macOS has no image type
 * for, and the picker would grey them out.
 */
export const withRawFiles = (accept: string): string =>
  `${accept},${RAW_ACCEPT}`;

/** The file picker's filter for the tools that take pictures. */
export const IMAGE_ACCEPT = withRawFiles('image/*');

/**
 * Whether a file chosen or dropped is a picture: by its type where it has
 * one, else by its name, as a RAW file's type is often empty.
 */
export const isPictureFile = (file: { name: string; type: string }) =>
  file.type.startsWith('image/') || fileKindOf(file.name) === 'image';

/** What is shown of a file that has no picture: its kind's icon. */
export const NO_PICTURE: FilePreview = { thumbnail: null, duration: null };

/**
 * Whether the main process is asked for a picture of a file the person
 * gave. Not for a camera RAW file: what it would make of one is the small
 * picture some RAW files carry first, or the camera's data as it was read,
 * so a RAW file shows its icon instead, as a HEIC file does.
 */
export const showsPicture = (name: string) => !isRawName(name);
