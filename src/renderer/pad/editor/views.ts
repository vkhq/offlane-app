// SPDX-License-Identifier: GPL-3.0-or-later
// How the editor draws what plain HTML can't show on its own: a task's tick
// box, a heading's fold arrow, and a page's pictures, fetched from the core.
// Each control works with the keyboard too (see setup.ts); the box and the
// arrow are named for VoiceOver.
import type { Node } from 'prosemirror-model';
import type {
  EditorView,
  NodeView,
  ViewMutationRecord,
} from 'prosemirror-view';

import { foldedHeadings, setFoldAt, setTaskAt } from './commands';
import type { PictureCache } from '../pictures';

type GetPos = () => number | undefined;

/** A list item: with a tick box before its words when it is a task. */
function listItemView(node: Node, view: EditorView, getPos: GetPos): NodeView {
  const dom = document.createElement('li');
  if (node.attrs.checked === null) return { dom, contentDOM: dom };

  dom.className = 'pad-task';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.className = 'pad-task-box';
  box.contentEditable = 'false';
  box.setAttribute('aria-label', 'Done');
  const content = document.createElement('div');
  content.className = 'pad-task-text';
  dom.append(box, content);

  const show = (checked: boolean) => {
    box.checked = checked;
    dom.dataset.checked = String(checked);
  };
  show(node.attrs.checked);
  // The editor keeps the cursor where it was; the box only ticks.
  box.addEventListener('mousedown', (event) => event.preventDefault());
  box.addEventListener('click', (event) => {
    // The box has already changed by now, and is changed back: what it
    // shows follows the page, which is asked rather than the box.
    event.preventDefault();
    const pos = getPos();
    if (pos === undefined) return;
    const ticked = view.state.doc.nodeAt(pos)?.attrs.checked === true;
    setTaskAt(pos, !ticked)(view.state, view.dispatch);
  });

  return {
    dom,
    contentDOM: content,
    update(next) {
      // A task that stops being one, or an item that becomes one, is drawn
      // afresh.
      if (next.type !== node.type || next.attrs.checked === null) return false;
      show(next.attrs.checked);
      return true;
    },
    ignoreMutation: (mutation: ViewMutationRecord) =>
      mutation.type !== 'selection' && mutation.target === box,
    stopEvent: (event) => event.target === box,
  };
}

/** A heading, with an arrow before it that folds its section away. */
function headingView(node: Node, view: EditorView, getPos: GetPos): NodeView {
  const dom = document.createElement(`h${node.attrs.level}`);
  dom.classList.add('pad-heading');
  const arrow = document.createElement('button');
  arrow.type = 'button';
  arrow.className = 'pad-fold';
  arrow.contentEditable = 'false';
  arrow.tabIndex = -1;
  const content = document.createElement('span');
  dom.append(arrow, content);

  const label = () => {
    const pos = getPos();
    const folded =
      pos !== undefined && foldedHeadings(view.state).includes(pos);
    arrow.setAttribute(
      'aria-label',
      folded ? 'Unfold Section' : 'Fold Section',
    );
    arrow.setAttribute('aria-expanded', String(!folded));
  };
  label();
  arrow.addEventListener('mousedown', (event) => event.preventDefault());
  arrow.addEventListener('click', (event) => {
    event.preventDefault();
    const pos = getPos();
    if (pos === undefined) return;
    const folded = foldedHeadings(view.state).includes(pos);
    setFoldAt(pos, !folded)(view.state, view.dispatch);
  });

  return {
    dom,
    contentDOM: content,
    update(next) {
      if (next.type !== node.type || next.attrs.level !== node.attrs.level) {
        return false;
      }
      // Folding changes only the heading's decorations, which come here.
      label();
      return true;
    },
    ignoreMutation: (mutation: ViewMutationRecord) =>
      mutation.type !== 'selection' && mutation.target === arrow,
    stopEvent: (event) => event.target === arrow,
  };
}

/** A picture: a page's own, fetched from the core; any other address is
 *  shown as its words, as nothing is loaded from outside. */
function imageView(node: Node, pictures: PictureCache): NodeView {
  const dom = document.createElement('span');
  dom.className = 'pad-picture';
  const words = () => node.attrs.alt || node.attrs.src;
  const img = document.createElement('img');
  img.alt = node.attrs.alt ?? '';
  void pictures.url(node.attrs.src).then((url) => {
    if (url) {
      img.src = url;
      dom.append(img);
    } else {
      dom.classList.add('pad-picture-missing');
      dom.textContent = words();
    }
  });
  return { dom, ignoreMutation: () => true };
}

/** The views the editor draws with. */
export const padNodeViews = (pictures: PictureCache) => ({
  list_item: (node: Node, view: EditorView, getPos: GetPos) =>
    listItemView(node, view, getPos),
  heading: (node: Node, view: EditorView, getPos: GetPos) =>
    headingView(node, view, getPos),
  image: (node: Node) => imageView(node, pictures),
});
