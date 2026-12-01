// Saves pages from one PDF, or several joined, as new files, as a page plan says.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type JobWork, notBuilt } from './context';

export const runPages: JobWork<'pages'> = async () => notBuilt();
