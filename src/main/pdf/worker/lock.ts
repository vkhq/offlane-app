// Saves a copy of a PDF that asks for a password, and may limit what it allows.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type JobWork, notBuilt } from './context';

export const runLock: JobWork<'lock'> = async () => notBuilt();
