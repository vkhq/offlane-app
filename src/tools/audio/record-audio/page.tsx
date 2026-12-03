import { standardTool } from '../../ui';
import { options } from 'offlane-core/tools/audio/record-audio/options';

export default standardTool({
  input: {
    kind: 'record',
    title: 'Ready to record',
    note: 'Records from the input chosen until you stop.',
    choice: 'input',
  },
  options,
  action: 'Save Recording',
});
