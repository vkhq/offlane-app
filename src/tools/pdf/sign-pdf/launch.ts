import { defineLaunch } from 'offlane-core/tools/launch';

// Where a signature goes is the person's to choose on its page, so the
// launcher opens it rather than running it.
export default defineLaunch({
  kind: 'editor',
  action: 'Sign',
});
