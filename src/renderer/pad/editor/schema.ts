// SPDX-License-Identifier: GPL-3.0-or-later
// What a Pad page can hold, as the editor knows it: what Markdown can say,
// and no more, so that everything typed is saved and comes back the same.
// Headings, paragraphs, quotes, code, rules, lists and task lists; emphasis,
// strong, inline code, links, pictures and line breaks. Each part also says
// how it is read from what is pasted in (Safari's rich text, among others)
// and how it is drawn; how it looks is pad.css's.
import { type NodeSpec, Schema } from 'prosemirror-model';

import { PAD_PICTURE_SCHEME } from 'offlane-core/shared/launcher/pad';

/** A list item's tick box, as pasted HTML may carry it. */
function checkedIn(dom: HTMLElement): boolean | null {
  const box = dom.querySelector(':scope > input[type="checkbox"]');
  if (dom.dataset.checked !== undefined) return dom.dataset.checked === 'true';
  return box instanceof HTMLInputElement ? box.checked : null;
}

const listItem: NodeSpec = {
  // Null for a plain item; true or false for a task, ticked or not.
  attrs: { checked: { default: null } },
  content: 'paragraph block*',
  defining: true,
  parseDOM: [
    {
      tag: 'li',
      getAttrs: (dom) => ({ checked: checkedIn(dom) }),
    },
  ],
  toDOM: (node) =>
    node.attrs.checked === null
      ? ['li', 0]
      : ['li', { 'data-checked': String(node.attrs.checked) }, 0],
};

/** Only a picture of the page's own is shown; any other address is kept
 *  as it was written, and drawn as its words (see pictures.ts). */
export const isPagePicture = (src: unknown): src is string =>
  typeof src === 'string' && src.startsWith(PAD_PICTURE_SCHEME);

export const padSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      parseDOM: [{ tag: 'p' }],
      toDOM: () => ['p', 0],
    },
    blockquote: {
      content: 'block+',
      group: 'block',
      parseDOM: [{ tag: 'blockquote' }],
      toDOM: () => ['blockquote', 0],
    },
    horizontal_rule: {
      group: 'block',
      parseDOM: [{ tag: 'hr' }],
      toDOM: () => ['div', ['hr']],
    },
    heading: {
      attrs: { level: { default: 1 } },
      content: '(text | image)*',
      group: 'block',
      defining: true,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
        tag: `h${level}`,
        attrs: { level },
      })),
      toDOM: (node) => [`h${node.attrs.level}`, 0],
    },
    code_block: {
      // What follows the opening fence: the code's language, usually.
      attrs: { params: { default: '' } },
      content: 'text*',
      group: 'block',
      code: true,
      defining: true,
      marks: '',
      parseDOM: [
        {
          tag: 'pre',
          preserveWhitespace: 'full',
          getAttrs: (dom) => ({ params: dom.dataset.params ?? '' }),
        },
      ],
      toDOM: (node) => [
        'pre',
        node.attrs.params ? { 'data-params': node.attrs.params } : {},
        ['code', 0],
      ],
    },
    ordered_list: {
      attrs: { order: { default: 1 }, tight: { default: true } },
      content: 'list_item+',
      group: 'block',
      parseDOM: [
        {
          tag: 'ol',
          getAttrs: (dom) => ({
            order: dom.hasAttribute('start')
              ? Number(dom.getAttribute('start')) || 1
              : 1,
            tight: true,
          }),
        },
      ],
      toDOM: (node) => [
        'ol',
        { start: node.attrs.order === 1 ? null : node.attrs.order },
        0,
      ],
    },
    bullet_list: {
      attrs: { tight: { default: true } },
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul', getAttrs: () => ({ tight: true }) }],
      toDOM: () => ['ul', 0],
    },
    list_item: listItem,
    text: { group: 'inline' },
    image: {
      inline: true,
      attrs: {
        src: {},
        alt: { default: null },
        title: { default: null },
      },
      group: 'inline',
      draggable: true,
      parseDOM: [
        {
          tag: 'img[src]',
          getAttrs: (dom) => ({
            src: dom.getAttribute('src'),
            title: dom.getAttribute('title'),
            alt: dom.getAttribute('alt'),
          }),
        },
      ],
      // Never the address itself: a page loads nothing from outside, and a
      // page's own picture is drawn by its view (see pictures.ts).
      toDOM: (node) => ['img', { alt: node.attrs.alt ?? '' }],
    },
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: () => ['br'],
    },
  },
  marks: {
    em: {
      parseDOM: [
        { tag: 'i' },
        { tag: 'em' },
        { style: 'font-style=italic' },
        {
          style: 'font-style=normal',
          clearMark: (mark) => mark.type.name === 'em',
        },
      ],
      toDOM: () => ['em'],
    },
    strong: {
      parseDOM: [
        { tag: 'strong' },
        // Some editors wrap everything in a <b> they then set to normal.
        {
          tag: 'b',
          getAttrs: (dom) => dom.style.fontWeight !== 'normal' && null,
        },
        {
          style: 'font-weight=400',
          clearMark: (mark) => mark.type.name === 'strong',
        },
        {
          style: 'font-weight',
          getAttrs: (value) => /^(bold(er)?|[5-9]\d{2,})$/.test(value) && null,
        },
      ],
      toDOM: () => ['strong'],
    },
    link: {
      attrs: { href: {}, title: { default: null } },
      inclusive: false,
      parseDOM: [
        {
          tag: 'a[href]',
          getAttrs: (dom) => ({
            href: dom.getAttribute('href'),
            title: dom.getAttribute('title'),
          }),
        },
      ],
      toDOM: (mark) => [
        'a',
        { href: mark.attrs.href, title: mark.attrs.title },
        0,
      ],
    },
    code: {
      code: true,
      parseDOM: [{ tag: 'code' }],
      toDOM: () => ['code'],
    },
  },
});
