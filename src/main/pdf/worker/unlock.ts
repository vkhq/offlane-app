// Saves a copy of a locked PDF that opens without its password.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type JobWork, notBuilt } from './context';

export const runUnlock: JobWork<'unlock'> = async () => notBuilt();
