// Makes one PDF of pictures, each laid on a sheet.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type JobWork, notBuilt } from './context';

export const runFromPictures: JobWork<'from-pictures'> = async () => notBuilt();
