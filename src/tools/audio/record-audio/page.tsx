import { standardTool } from '../../ui';
import { options } from './options';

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
