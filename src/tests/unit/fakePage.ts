// SPDX-License-Identifier: GPL-3.0-or-later
// A small fake page for drawing a screen with React where there is no
// browser: only the parts React and the screens use. Tests that load it set
// it up as `document` before loading the screen's modules.
/** A node of the fake page. */
export class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  nodeValue: string | null = null;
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
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (text) this.appendChild(this.ownerDocument.createTextNode(text));
  }
  get data() {
    return this.nodeValue ?? '';
  }
  set data(text: string) {
    this.nodeValue = text;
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
    // As a page does, the focus goes to nothing with the element that had it.
    const page = this.ownerDocument;
    if (child instanceof FakeElement && child.contains(page.activeElement)) {
      page.activeElement = page.body;
    }
    this.childNodes = this.childNodes.filter((node) => node !== child);
    child.parentNode = null;
    return child;
  }
  addEventListener() {}
  removeEventListener() {}
}

/** One attribute test of a selector: `[name]` or `[name="value"]`. */
function hasAttribute(element: FakeElement, test: string): boolean {
  const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(test) ?? [];
  if (name === undefined)
    throw new Error(`Not a selector the fake knows: ${test}`);
  const given = element.getAttribute(name);
  return given !== null && (value === undefined || given === value);
}

/** Whether `element` matches one of a list of simple selectors. */
function matches(element: FakeElement, selector: string): boolean {
  return selector.split(',').some((one) => {
    const [, tag, rest] = /^\s*([a-z]*)(.*?)\s*$/.exec(one) ?? [];
    if (tag && element.tagName !== tag.toUpperCase()) return false;
    const tests = rest.match(/:not\(\[[^\]]+\]\)|\[[^\]]+\]/g) ?? [];
    if (tests.join('') !== rest) {
      throw new Error(`Not a selector the fake knows: ${one}`);
    }
    return tests.every((test) =>
      test.startsWith(':not(')
        ? !hasAttribute(element, test.slice(5, -1))
        : hasAttribute(element, test),
    );
  });
}

/** An element of the fake page, which can take the focus. */
export class FakeElement extends FakeNode {
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  /** A control's `disabled`, as a property that follows the attribute, as
   *  in a browser, whichever of the two React sets. */
  get disabled() {
    return this.attributes.has('disabled');
  }
  set disabled(value: boolean) {
    if (value) this.attributes.set('disabled', '');
    else this.attributes.delete('disabled');
  }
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
  /** Its classes, kept in its `class` as the page keeps them. */
  get classList() {
    const names = () => new Set(this.getAttribute('class')?.match(/\S+/g));
    const keep = (kept: Set<string>) =>
      this.setAttribute('class', [...kept].join(' '));
    return {
      contains: (name: string) => names().has(name),
      add: (name: string) => keep(names().add(name)),
      remove: (name: string) => {
        const kept = names();
        if (kept.delete(name)) keep(kept);
      },
    };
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
  toggleAttribute(name: string, on = !this.hasAttribute(name)) {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
    return on;
  }
  /** The elements under this one, in the page's order. */
  get children(): FakeElement[] {
    return this.childNodes.filter(
      (node): node is FakeElement => node instanceof FakeElement,
    );
  }
  contains(node: unknown): boolean {
    for (let at = node as FakeNode | null; at; at = at.parentNode) {
      if (at === this) return true;
    }
    return false;
  }
  /** Every element under this one that `selector` matches: a list of
   *  simple selectors of a tag, attributes and `:not` of an attribute,
   *  which is all the screens ask for. */
  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (matches(child, selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
  /** The first element under this one that `selector` matches, or null. */
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  /** Every element is drawn. */
  getClientRects() {
    return { length: 1 };
  }
  focus() {
    // A window that isn't in front ignores the focus it is given.
    if (this.ownerDocument.ignoresFocus) return;
    // Nor does a control that is off take it, or one no longer on the page.
    if (this.disabled || !this.isConnected) return;
    this.ownerDocument.activeElement = this;
  }
  blur() {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
  }
  /** Whether a field's text was chosen, to be typed over. */
  selected = false;
  select() {
    this.selected = true;
  }
}

/** The fake page itself. */
export class FakeDocument extends FakeNode {
  documentElement: FakeElement;
  body: FakeElement;
  activeElement: FakeElement;
  defaultView: unknown = null;
  /** Set while the window isn't in front, as while macOS's folder dialog
   *  closes over it: focus given then is lost. */
  ignoresFocus = false;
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
  getSelection() {
    return null;
  }
}
