import { drop, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/files/extract-archive/options';

// Archives have no kind of their own among the kinds of file, so any file
// is taken, and one that isn't an archive is refused as it is run.
export default standardTool({
  input: drop('file', '*/*', 'ZIP, 7z, RAR, tar, ISO and cpio'),
  options,
  action: 'Extract',
});
