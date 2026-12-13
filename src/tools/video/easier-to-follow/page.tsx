import { dropVideos, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/video/easier-to-follow/options';
import { FollowEditor } from './FollowEditor';

export default standardTool({
  input: dropVideos(),
  options,
  action: 'Apply',
  // The recording, with the zooms its clicks make, each of which can be
  // turned off; one recording at a time.
  editor: FollowEditor,
});
