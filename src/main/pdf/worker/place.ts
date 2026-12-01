// Saves a copy of a PDF with things put on its pages and its form filled in.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type JobWork, notBuilt } from './context';

export const runPlace: JobWork<'place'> = async () => notBuilt();
