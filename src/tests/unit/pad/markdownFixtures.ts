// SPDX-License-Identifier: GPL-3.0-or-later
// Pages as Pad writes them: each is read into the editor and written back,
// and must come out the same, character for character.

const picture = 'pad-picture:0123456789abcdef0123456789abcdef';

export const PAGES: ReadonlyArray<readonly [name: string, text: string]> = [
  ['an empty page', ''],
  ['one line', 'Buy milk'],
  ['paragraphs', 'First thought.\n\nSecond thought, a little longer.'],
  [
    'every heading',
    '# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six',
  ],
  ['a heading over words', '# Plans\n\nWhat to do this week.'],
  ['emphasis', 'Some *slanted*, some **bold**, and ***both***.'],
  ['inline code', 'Run `npm test` before `git push`.'],
  ['code with backticks in it', 'Type `` a`b `` exactly.'],
  ['a fenced block', '```\nplain code\n  indented\n```'],
  ['a fenced block with its language', '```ts\nconst a: number = 1;\n```'],
  ['a fence inside code', '````\n```\nnested\n```\n````'],
  ['a quote', '> Simple is better.'],
  ['a quote of two paragraphs', '> One.\n>\n> Two.'],
  ['a quote with a list', '> - a\n> - b'],
  ['a bullet list', '- apples\n- pears\n- plums'],
  ['a nested list', '- fruit\n  - apples\n  - pears\n- bread'],
  ['a loose list', '- one\n\n- two'],
  ['a numbered list', '1. first\n2. second\n3. third'],
  ['a numbered list from five', '5. five\n6. six'],
  // Its numbers lined up on their right.
  [
    'a long numbered list',
    Array.from(
      { length: 10 },
      (_, at) => `${String(at + 1).padStart(2)}. item`,
    ).join('\n'),
  ],
  ['tasks', '- [ ] call the bank\n- [x] post the letter'],
  ['an empty task', '- [ ]'],
  ['tasks among items', '- [ ] to do\n- just a note\n- [x] done'],
  ['nested tasks', '- [ ] trip\n  - [x] tickets\n  - [ ] bags'],
  ['a task with marks', '- [ ] read **this** and *that*'],
  ['brackets that aren’t a task', '- \\[ \\] only words'],
  ['a link', 'See [the guide](https://example.com/guide).'],
  ['a link with a title', '[home](https://example.com "Home page")'],
  ['a bare address', '<https://example.com>'],
  ['a picture', `Before\n\n![](${picture})\n\nAfter`],
  ['a picture with words', `![a cat on a mat](${picture})`],
  ['a line break', 'one\\\ntwo'],
  ['a rule', 'above\n\n---\n\nbelow'],
  [
    'characters Markdown would read',
    '1\\. not a list, a # mid-line, \\*not slanted\\*',
  ],
  ['words in other scripts', 'Grüße, 你好, مرحبا, こんにちは 🎉'],
];
