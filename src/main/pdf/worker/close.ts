// Closes a PDF the reader has open.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type AskWork, notBuilt } from './context';

export const answerClose: AskWork<'close'> = async () => notBuilt();
