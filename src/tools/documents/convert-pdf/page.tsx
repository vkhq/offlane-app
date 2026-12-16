// SPDX-License-Identifier: GPL-3.0-or-later
import { options } from 'offlane-core/tools/documents/convert-pdf/options';
import { dropPdfs, standardTool } from '../../ui';
import { BeforeConverting } from './BeforeConverting';

export default standardTool({
  input: dropPdfs(),
  options,
  action: 'Convert',
  // What the format chosen keeps and loses, and which PDFs are scans, read
  // before the button, as the result can't show what it left out.
  preview: { label: 'Before You Convert', view: BeforeConverting },
});
