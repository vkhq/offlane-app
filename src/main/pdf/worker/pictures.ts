// Saves pages of a PDF as pictures.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type JobWork, notBuilt } from './context';

export const runPictures: JobWork<'pictures'> = async () => notBuilt();
