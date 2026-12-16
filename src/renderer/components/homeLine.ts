// SPDX-License-Identifier: GPL-3.0-or-later
// The line under Home's heading, said from the tools it lists, so it stays
// true as tools and groups come and go. No Electron, Node or React import,
// so the unit tests load it.

/** A group's name as it reads in a sentence: "video", "images", and an
 *  initialism made plural, as "PDFs". */
const inSentence = (name: string) =>
  /^[A-Z]{2,}$/.test(name) ? `${name}s` : name.toLowerCase();

/** Words joined as a list is said: "a, b and c". */
function listed(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * "56 tools for video, audio, images, PDFs, documents, text and files, all
 * in one place.": how many tools are listed, and each group they are in, in
 * the order they are listed.
 */
export function homeLine(
  groups: readonly { name: string; tools: readonly unknown[] }[],
): string {
  const shown = groups.filter((group) => group.tools.length > 0);
  const count = shown.reduce((sum, group) => sum + group.tools.length, 0);
  const tools = `${count} ${count === 1 ? 'tool' : 'tools'}`;
  if (shown.length === 0) return `${tools}, all in one place.`;
  return `${tools} for ${listed(shown.map((group) => inSentence(group.name)))}, all in one place.`;
}
