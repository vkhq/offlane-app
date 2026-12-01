// Makes a PDF smaller by drawing its pictures again at fewer dots an inch.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type JobWork, notBuilt } from './context';

export const runCompress: JobWork<'compress'> = async () => notBuilt();
