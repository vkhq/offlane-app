// SPDX-License-Identifier: GPL-3.0-or-later
// A small fake page that fires events, for drawing a screen with React where
// there is no browser: focus moves fire focusin and focusout through it, and
// events go down to their target and back up, as a page's do. Tests that
// load it set it up as `document` before loading the screen's modules.
export type Listener = {
  type: string;
  fn: (event: FakeEvent) => void;
  capture: boolean;
};

/** An event of the fake page, as React reads one. */
export class FakeEvent {
  defaultPrevented = false;
  stopped = false;
  currentTarget: FakeNode | null = null;
  readonly timeStamp = 0;
  readonly bubbles = true;
  readonly cancelable = true;
  constructor(
    readonly type: string,
    readonly target: FakeNode,
    readonly relatedTarget: FakeNode | null,
  ) {}
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this.stopped = true;
  }
}

/** A node of the fake page. */
export class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  nodeValue: string | null = null;
  listeners: Listener[] = [];
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
    readonly ownerDocument: FakeDocument,
  ) {}
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): FakeNode | null {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get isConnected(): boolean {
    return this.parentNode !== null && this.parentNode.isConnected;
  }
  get textContent(): string {
    if (this.nodeType === 3) return this.nodeValue ?? '';
    return this.childNodes.map((child) => child.textContent).join('');
  }
  set textContent(text: string) {
    // removeChild leaves this list as it is, making a new one.
    for (const child of this.childNodes) this.removeChild(child);
    if (text) this.appendChild(this.ownerDocument.createTextNode(text));
  }
  get data() {
    return this.nodeValue ?? '';
  }
  set data(text: string) {
    this.nodeValue = text;
  }
  contains(node: FakeNode | null): boolean {
    for (let at = node; at; at = at.parentNode) if (at === this) return true;
    return false;
  }
  appendChild(child: FakeNode) {
    return this.insertBefore(child, null);
  }
  insertBefore(child: FakeNode, next: FakeNode | null) {
    child.parentNode?.removeChild(child);
    const at = next ? this.childNodes.indexOf(next) : -1;
    if (at === -1) this.childNodes.push(child);
    else this.childNodes.splice(at, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: FakeNode) {
    // As a page does, the keys go to nothing with the element that had them.
    const page = this.ownerDocument;
    if (child.contains(page.activeElement)) page.activeElement = page.body;
    this.childNodes = this.childNodes.filter((node) => node !== child);
    child.parentNode = null;
    return child;
  }
  addEventListener(
    type: string,
    fn: (event: FakeEvent) => void,
    options?: boolean | { capture?: boolean },
  ) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    this.listeners.push({ type, fn, capture });
  }
  removeEventListener(
    type: string,
    fn: (event: FakeEvent) => void,
    options?: boolean | { capture?: boolean },
  ) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    this.listeners = this.listeners.filter(
      (one) => !(one.type === type && one.fn === fn && one.capture === capture),
    );
  }
  /** Fires `event` down to its target and back up, as a page does. */
  dispatch(event: FakeEvent) {
    const path: FakeNode[] = [this];
    for (let at = this.parentNode; at; at = at.parentNode) path.push(at);
    const call = (node: FakeNode, capture: boolean) => {
      event.currentTarget = node;
      // removeEventListener leaves this list as it is, making a new one.
      for (const one of node.listeners) {
        if (one.type === event.type && one.capture === capture) one.fn(event);
      }
    };
    for (const node of [...path].reverse()) {
      if (event.stopped) break;
      call(node, true);
    }
    for (const node of path) {
      if (event.stopped) break;
      call(node, false);
    }
  }
}

/** An element of the fake page, which can take the keys. */
export class FakeElement extends FakeNode {
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  scrollTop = 0;
  scrollHeight = 0;
  clientHeight = 0;
  selectionStart = 0;
  selectionEnd = 0;
  /** Whether its ring shows, as the keys came to it. */
  ring = false;
  constructor(
    tag: string,
    owner: FakeDocument,
    readonly namespaceURI = 'http://www.w3.org/1999/xhtml',
  ) {
    super(1, tag.toUpperCase(), owner);
  }
  get tagName() {
    return this.nodeName;
  }
  get dataset(): Record<string, string> {
    const data: Record<string, string> = {};
    for (const [name, value] of this.attributes) {
      if (name.startsWith('data-')) {
        data[
          name.slice(5).replace(/-(.)/g, (_, a: string) => a.toUpperCase())
        ] = value;
      }
    }
    return data;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  /** The elements right under this one, in the page's order. */
  get children(): FakeElement[] {
    return this.childNodes.filter(
      (node): node is FakeElement => node instanceof FakeElement,
    );
  }
  matches(selector: string) {
    if (selector === ':focus-visible') return this.ring;
    return matchesSimple(this, selector);
  }
  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    const above = this.parentNode;
    return above instanceof FakeElement ? above.closest(selector) : null;
  }
  querySelector(selector: string): FakeElement | null {
    return query(this, selector)[0] ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return query(this, selector);
  }
  focus(options?: { focusVisible?: boolean }) {
    const page = this.ownerDocument;
    const was = page.activeElement;
    if (was === this) return;
    this.ring = options?.focusVisible ?? true;
    page.activeElement = this;
    if (was !== page.body) was.dispatch(new FakeEvent('focusout', was, this));
    this.dispatch(
      new FakeEvent('focusin', this, was === page.body ? null : was),
    );
  }
  blur() {
    const page = this.ownerDocument;
    if (page.activeElement !== this) return;
    page.activeElement = page.body;
    this.dispatch(new FakeEvent('focusout', this, null));
  }
}

/** Whether `element` is a match for one simple selector: a tag, an id, an
 *  attribute and `:not(...)` of one, as the cards ask. */
function matchesSimple(element: FakeElement, selector: string): boolean {
  const not = /^(.*?):not\((.*)\)$/.exec(selector);
  if (not) {
    return (
      (not[1] === '' || matchesSimple(element, not[1]!)) &&
      !matchesSimple(element, not[2]!)
    );
  }
  const id = /^#([\w-]+)$/.exec(selector);
  if (id) return element.getAttribute('id') === id[1];
  const attribute = /^(\w*)\[([\w-]+)\]$/.exec(selector);
  if (attribute) {
    return (
      (!attribute[1] || element.tagName === attribute[1].toUpperCase()) &&
      element.hasAttribute(attribute[2]!)
    );
  }
  return element.tagName === selector.toUpperCase();
}

/** The elements under `root` matching `selector`, in the page's order: one
 *  simple selector, or an ancestor's and then one under it. */
function query(root: FakeNode, selector: string): FakeElement[] {
  const all = (node: FakeNode): FakeElement[] =>
    node.childNodes.flatMap((child) =>
      child instanceof FakeElement ? [child, ...all(child)] : all(child),
    );
  const [outer, inner] = selector.split(/\s+(?![^(]*\))/);
  if (inner) {
    return all(root)
      .filter((one) => matchesSimple(one, outer!))
      .flatMap((one) => query(one, inner));
  }
  return all(root).filter((one) => matchesSimple(one, outer!));
}

/** The fake page itself. */
export class FakeDocument extends FakeNode {
  documentElement: FakeElement;
  body: FakeElement;
  activeElement: FakeElement;
  defaultView: unknown = null;
  constructor() {
    super(9, '#document', undefined as never);
    (this as { ownerDocument: FakeDocument }).ownerDocument = this;
    this.documentElement = this.createElement('html');
    this.body = this.createElement('body');
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  override get isConnected() {
    return true;
  }
  createElement(tag: string) {
    return new FakeElement(tag, this);
  }
  createElementNS(space: string, tag: string) {
    return new FakeElement(tag, this, space);
  }
  createTextNode(text: string) {
    const node = new FakeNode(3, '#text', this);
    node.nodeValue = text;
    return node;
  }
  querySelector(selector: string): FakeElement | null {
    return query(this, selector)[0] ?? null;
  }
  getSelection() {
    return null;
  }
}
