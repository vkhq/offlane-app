// SPDX-License-Identifier: GPL-3.0-or-later
import { Desk, type ToolPageProps } from '../../ui';
import { AddPageNumbers } from './Screen';

/** What its runs do, as History, the launcher and its strip say it. */
const words = { action: 'Add Page Numbers' };

// The screen is in Screen.tsx; here it is given the app's Desk, which says
// where files of another kind could go and what could follow a run.
export default function AddPageNumbersPage({ tool }: ToolPageProps) {
  return <AddPageNumbers tool={tool} DeskView={Desk} {...words} />;
}
