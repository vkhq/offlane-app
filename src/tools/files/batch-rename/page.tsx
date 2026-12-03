import { drop, standardTool, withFolders } from '../../ui';
import { options } from 'offlane-core/tools/files/batch-rename/options';
import { RenameList } from './RenameList';

// Files and folders, never links: only what is on this Mac can be renamed.
// A folder dropped is renamed itself; what is in it is left alone.
export default standardTool({
  input: withFolders(drop('file', '*/*', 'any file or folder', false)),
  options,
  action: 'Rename',
  list: RenameList,
});
