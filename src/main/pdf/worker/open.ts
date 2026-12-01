// Opens a PDF in the reader and says what it holds.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type AskWork, notBuilt } from './context';

export const answerOpen: AskWork<'open'> = async () => notBuilt();
