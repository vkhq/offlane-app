// Reads a PDF's form fields: what each is, where, and what it holds.
//
// Listed in dispatch.ts; this file is where the work goes. Until it is
// done, it says so, and nothing is read or written.
import { type AskWork, notBuilt } from './context';

export const answerFields: AskWork<'fields'> = async () => notBuilt();
