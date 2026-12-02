import { Desk, type ToolPageProps } from '../../ui';
import { MergePdfs } from './Screen';

/** What its runs do, as History, the launcher and its strip say it. */
const words = { action: 'Merge' };

// The screen is in Screen.tsx; here it is given the app's Desk, which says
// where files of another kind could go and what could follow a run.
export default function MergePdfsPage({ tool }: ToolPageProps) {
  return <MergePdfs tool={tool} DeskView={Desk} {...words} />;
}
