// Reads a page's words, with where each is on the page.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type AskWork, notBuilt } from './context';

export const answerText: AskWork<'text'> = async () => notBuilt();
