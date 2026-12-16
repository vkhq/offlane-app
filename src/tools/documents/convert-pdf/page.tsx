// SPDX-License-Identifier: GPL-3.0-or-later
import { options } from 'offlane-core/tools/documents/convert-pdf/options';
import { dropPdfs, standardTool } from '../../ui';

export default standardTool({
  input: dropPdfs(),
  options,
  action: 'Convert',
});
