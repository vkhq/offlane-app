// Opens a locked PDF in the reader with its password.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type AskWork, notBuilt } from './context';

export const answerUnlock: AskWork<'unlock'> = async () => notBuilt();
