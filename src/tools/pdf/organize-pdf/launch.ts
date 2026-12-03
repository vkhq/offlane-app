import { defineLaunch } from 'offlane-core/tools/launch';

// The order of the pages is the person's to give on its page, so the
// launcher opens it rather than running it.
export default defineLaunch({
  kind: 'editor',
  action: 'Save',
});
