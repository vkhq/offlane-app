// SPDX-License-Identifier: GPL-3.0-or-later
// A Pad page's Markdown, read into the editor and written back out. What is
// written is CommonMark, with task list items as `- [ ] ` and `- [x] `, and
// reading what was written gives the same page again (the tests hold it to
// that). Raw HTML in a page is kept as its text, never run.
import MarkdownIt, { type StateCore, type Token } from 'markdown-it';
import {
  defaultMarkdownSerializer,
  MarkdownParser,
  MarkdownSerializer,
} from 'prosemirror-markdown';
import type { Node } from 'prosemirror-model';

import { padSchema } from './schema';

/** A task's box at the start of an item's first line, as it was typed:
 *  an escaped bracket (`\[ ]`) is words, not a box. */
const TASK = /^\[([ xX])\](?:[ \t]+|$)/;

/**
 * Marks each list item whose first line starts with a box as a task, ticked
 * or not, and takes the box out of its words. Runs once the inline text is
 * read, so the box is matched on what was typed and taken from what is
 * shown.
 */
function taskItems(state: StateCore): void {
  const { tokens } = state;
  for (let i = 0; i + 2 < tokens.length; i++) {
    const [item, paragraph, inline] = [tokens[i], tokens[i + 1], tokens[i + 2]];
    if (
      item.type !== 'list_item_open' ||
      paragraph.type !== 'paragraph_open' ||
      inline.type !== 'inline'
    ) {
      continue;
    }
    const box = TASK.exec(inline.content);
    const first = inline.children?.[0];
    if (!box || first?.type !== 'text') continue;
    const shown = TASK.exec(first.content);
    if (!shown) continue;
    item.attrSet('data-checked', String(box[1] !== ' '));
    first.content = first.content.slice(shown[0].length);
    inline.content = inline.content.slice(box[0].length);
  }
}

const tokenizer = new MarkdownIt('commonmark', { html: false });
tokenizer.core.ruler.push('pad_tasks', taskItems);

/** Whether a list's items are kept apart by blank lines. */
function listIsTight(tokens: Token[], at: number): boolean {
  for (let i = at + 1; i < tokens.length; i++) {
    if (tokens[i].type !== 'list_item_open') return tokens[i].hidden;
  }
  return false;
}

const parser = new MarkdownParser(padSchema, tokenizer, {
  blockquote: { block: 'blockquote' },
  paragraph: { block: 'paragraph' },
  list_item: {
    block: 'list_item',
    getAttrs: (token) => {
      const checked = token.attrGet('data-checked');
      return { checked: checked === null ? null : checked === 'true' };
    },
  },
  bullet_list: {
    block: 'bullet_list',
    getAttrs: (_token, tokens, at) => ({ tight: listIsTight(tokens, at) }),
  },
  ordered_list: {
    block: 'ordered_list',
    getAttrs: (token, tokens, at) => ({
      order: Number(token.attrGet('start')) || 1,
      tight: listIsTight(tokens, at),
    }),
  },
  heading: {
    block: 'heading',
    getAttrs: (token) => ({ level: Number(token.tag.slice(1)) }),
  },
  code_block: { block: 'code_block', noCloseToken: true },
  fence: {
    block: 'code_block',
    getAttrs: (token) => ({ params: token.info || '' }),
    noCloseToken: true,
  },
  hr: { node: 'horizontal_rule' },
  image: {
    node: 'image',
    getAttrs: (token) => ({
      src: token.attrGet('src'),
      title: token.attrGet('title') || null,
      alt: token.children?.[0]?.content || null,
    }),
  },
  hardbreak: { node: 'hard_break' },
  em: { mark: 'em' },
  strong: { mark: 'strong' },
  link: {
    mark: 'link',
    getAttrs: (token) => ({
      href: token.attrGet('href'),
      title: token.attrGet('title') || null,
    }),
  },
  code_inline: { mark: 'code', noCloseToken: true },
});

const base = defaultMarkdownSerializer.nodes;

const serializer = new MarkdownSerializer(
  {
    ...base,
    // Dashes, as most people type them.
    bullet_list: (state, node) => state.renderList(node, '  ', () => '- '),
    list_item: (state, node, parent, index) => {
      if (node.attrs.checked !== null) {
        state.write(node.attrs.checked ? '[x] ' : '[ ] ');
      }
      base.list_item(state, node, parent, index);
    },
  },
  defaultMarkdownSerializer.marks,
);

/** A page's text as the editor's document. An empty page is one empty
 *  paragraph, ready to type in. */
export function fromMarkdown(text: string): Node {
  return parser.parse(text);
}

/** The editor's document as a page's text, ending with no blank line. */
export function toMarkdown(doc: Node): string {
  return serializer.serialize(doc, { tightLists: true }).replace(/\s+$/, '');
}
