// SPDX-License-Identifier: GPL-3.0-or-later
// The little of markdown-it that Pad's editor uses: the package carries no
// types of its own. Its tokens are read and changed by the rule that finds
// task list items (see markdown.ts).
declare module 'markdown-it' {
  export class Token {
    type: string;
    tag: string;
    content: string;
    info: string;
    markup: string;
    nesting: number;
    hidden: boolean;
    children: Token[] | null;
    attrs: [string, string][] | null;
    attrGet(name: string): string | null;
    attrSet(name: string, value: string): void;
  }

  export interface StateCore {
    tokens: Token[];
  }

  interface Ruler<Rule> {
    push(name: string, rule: Rule): void;
    after(afterName: string, name: string, rule: Rule): void;
  }

  export interface Options {
    html?: boolean;
    linkify?: boolean;
    typographer?: boolean;
  }

  export default class MarkdownIt {
    constructor(preset?: 'commonmark' | 'default' | 'zero', options?: Options);
    core: { ruler: Ruler<(state: StateCore) => void> };
    parse(src: string, env: object): Token[];
  }
}
