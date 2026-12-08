import { drop, standardTool, withFolders } from '../../ui';
import { options } from 'offlane-core/tools/files/create-archive/options';

// Files and folders, never links: only what is on this Mac can be packed.
// A folder dropped goes in as itself, with all that is in it.
export default standardTool({
  input: withFolders(drop('file', '*/*', 'any file or folder')),
  options,
  action: 'Create Archive',
});
