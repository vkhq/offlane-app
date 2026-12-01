// Reads a PDF's bookmarks, with the page each goes to.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type AskWork, notBuilt } from './context';

export const answerOutline: AskWork<'outline'> = async () => notBuilt();
