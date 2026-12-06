import { dropAudio, standardTool } from '../../ui';
import { options } from 'offlane-core/tools/audio/clean-up-audio/options';

export default standardTool({
  input: dropAudio(),
  options,
  action: 'Clean Up',
  blocked: (values) =>
    values.reduceNoise || values.normalizeVolume || values.removeSilence
      ? null
      : 'Turn on at least one option to clean up.',
});
