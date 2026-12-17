// SPDX-License-Identifier: GPL-3.0-or-later
// Where the focus starts on the folder's first screen, drawn as the window
// draws it, with its effects run, once main has answered with the folder
// it suggests: Cancel from Settings or Home, Change… on a first start, and
// never Use This Folder, which one stray Return would press. Also, the
// folder's Change Password… form, which forgets what was typed in it once
// a poll puts it away.
//
// There is no browser here, so the screen is drawn into a small fake page
// with only the parts React and the screen use.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import type { OfflaneFolderApi } from '../../shared/offlaneFolder';

/** A node of the fake page. */
class FakeNode {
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
    this.childNodes = this.childNodes.filter((node) => node !== child);
    child.parentNode = null;
    return child;
  }
  addEventListener() {}
  removeEventListener() {}
}

/** An element of the fake page, which can take the focus. */
class FakeElement extends FakeNode {
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  disabled = false;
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
  focus() {
    this.ownerDocument.activeElement = this;
  }
  blur() {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
  }
}

/** The fake page itself. */
class FakeDocument extends FakeNode {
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
  getSelection() {
    return null;
  }
}

/** The folder Offlane suggests, as main answers it. */
const suggested = {
  use: 'create',
  where: '~/Offlane',
  found: null,
  notes: [],
} as unknown as Awaited<ReturnType<OfflaneFolderApi['suggest']>>;

let page: FakeDocument;
let draw: (keepsResults: boolean) => Promise<string>;
/** Draws the screen and leaves it open, for a test to press its buttons. */
let show: (keepsResults: boolean) => Promise<{
  box: FakeElement;
  close: () => Promise<void>;
}>;
/** What the folder dialog behind Change… answers: null once it is closed. */
let changeAnswer: () => Promise<
  Awaited<ReturnType<OfflaneFolderApi['change']>>
> = () => new Promise(() => {});

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** The buttons under `node` that Tab can land on, in the page's order,
 *  which is the order Tab takes them in. */
function tabOrder(node: FakeNode): string[] {
  const inner = node.childNodes.flatMap((child) => tabOrder(child));
  return node instanceof FakeElement &&
    node.nodeName === 'BUTTON' &&
    !node.hasAttribute('disabled')
    ? [node.textContent, ...inner]
    : inner;
}

/** Presses a button as a click would, through what React gave it. */
async function press(button: FakeElement) {
  const props = Object.entries(button).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as { onClick?: () => void } | undefined;
  assert.ok(props?.onClick, 'the button can be pressed');
  await act(async () => props.onClick?.());
}

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const offlaneFolder: OfflaneFolderApi = {
    state: never,
    suggest: async () => suggested,
    change: () => changeAnswer(),
    open: never,
    use: never,
    setPassword: never,
    unlock: never,
    details: never,
    size: never,
    move: never,
    confirmMove: never,
    useHere: never,
    check: never,
    stop: never,
    reveal: never,
    resultsHere: never,
    changePassword: never,
    trashOld: never,
    keepOld: never,
  };
  const view = {
    document: page,
    offlaneFolder,
    usage: {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
  };
  page.defaultView = view;
  // The page's copies are made from `window` as their modules load, so the
  // fake page is in place first.
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { FolderSteps } =
    await import('../../renderer/settings/folder/FolderSteps');
  show = async (keepsResults) => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () => {
      root.render(
        createElement(FolderSteps, { keepsResults, onDone: () => {} }),
      );
    });
    await act(async () => {});
    return {
      box,
      close: async () => {
        await act(async () => root.unmount());
        box.parentNode?.removeChild(box);
      },
    };
  };
  draw = async (keepsResults) => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    page.activeElement = page.body;
    const root = createRoot(box as never);
    await act(async () => {
      root.render(
        createElement(FolderSteps, { keepsResults, onDone: () => {} }),
      );
    });
    // Main's answer, and the screen drawn again with it.
    await act(async () => {});
    const focused = page.activeElement;
    assert.match(box.textContent, /~\/Offlane/, 'the suggested folder');
    const name = focused.textContent;
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
    return name;
  };
});

describe('the focus on the folder’s first screen', () => {
  test('starts on Cancel from Settings or Home', async () => {
    assert.equal(await draw(true), 'Cancel');
  });

  test('starts on Change… on a first start, with no Cancel', async () => {
    assert.equal(await draw(false), 'Change…');
  });

  test('never starts on Use This Folder', async () => {
    for (const keepsResults of [true, false]) {
      assert.notEqual(await draw(keepsResults), 'Use This Folder');
    }
  });
});

describe('Tab on the folder’s first screen', () => {
  test('goes from Cancel to Change…, then Use This Folder, then a folder made before', async () => {
    const screen = await show(true);
    const order = tabOrder(screen.box);
    const from = order.indexOf('Cancel');
    assert.ok(from >= 0);
    const turn = [...order.slice(from), ...order.slice(0, from)];
    assert.deepEqual(turn, [
      'Cancel',
      'Change…',
      'Use This Folder',
      'I Already Have an Offlane Folder…',
    ]);
    // The focus still starts on Cancel.
    assert.equal(page.activeElement.textContent, 'Cancel');
    await screen.close();
  });

  test('on a first start, from Change… to Use This Folder', async () => {
    const screen = await show(false);
    assert.deepEqual(tabOrder(screen.box), [
      'Change…',
      'Use This Folder',
      'I Already Have an Offlane Folder…',
    ]);
    assert.equal(page.activeElement.textContent, 'Change…');
    await screen.close();
  });
});

describe('the focus after the folder’s first screen is left', () => {
  test('comes back to Change… once the folder dialog is closed', async () => {
    changeAnswer = async () => null;
    const screen = await show(false);
    const [change] = findAll(screen.box, 'Change…');
    const [useIt] = findAll(screen.box, 'Use This Folder');
    // The focus is somewhere else in the screen as Change… is pressed.
    useIt.focus();
    await press(change);
    await act(async () => {});
    assert.equal(page.activeElement, change);
    await screen.close();
  });

  test('goes back to what opened the screen once it closes', async () => {
    const opener = page.createElement('button');
    opener.textContent = 'Choose Folder…';
    page.body.appendChild(opener);
    opener.focus();
    const screen = await show(true);
    assert.equal(page.activeElement.textContent, 'Cancel');
    await screen.close();
    assert.equal(page.activeElement, opener);
    page.body.removeChild(opener);
  });
});

describe('Change Password… when the folder changes under it', () => {
  /** The input whose label is `label`, under `node`. */
  function field(node: FakeNode, label: string): FakeElement | undefined {
    for (const child of node.childNodes) {
      const found = field(child, label);
      if (found) return found;
    }
    return node instanceof FakeElement &&
      node.nodeName === 'INPUT' &&
      node.getAttribute('aria-label') === label
      ? node
      : undefined;
  }
  /** Types into an input as a person would, through what React gave it. */
  async function type(input: FakeElement, text: string) {
    const props = Object.entries(input).find(([name]) =>
      name.startsWith('__reactProps$'),
    )?.[1] as { onChange?: (event: unknown) => void } | undefined;
    assert.ok(props?.onChange, 'the field can be typed in');
    await act(async () => props.onChange?.({ target: { value: text } }));
  }

  test('forgets what was typed once a poll puts the form away', async () => {
    const { createRoot } = await import('react-dom/client');
    const { Password } =
      await import('../../renderer/settings/folder/OfflaneFolder');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    const draw = (privateState: string) =>
      act(async () =>
        root.render(
          createElement(Password, {
            view: { private: privateState, privateWords: 'Words.' } as never,
            busy: false,
            disabled: false,
            onBusy: () => {},
            onDone: () => {},
          }),
        ),
      );
    await draw('saved');
    await press(findAll(box, 'Change Password…')[0]);
    await type(field(box, 'Current password')!, 'the old password');
    await type(field(box, 'New password')!, 'a long new password');
    // This Mac loses the folder's key: the form goes, and the one to
    // unlock the folder takes its place, with nothing typed in it.
    await draw('locked');
    assert.equal(field(box, 'Current password'), undefined);
    assert.equal(
      (field(box, 'Password') as unknown as { value?: string }).value ?? '',
      '',
    );
    // The key is back: Change Password… is offered again, not the form
    // with the passwords typed before.
    await draw('saved');
    assert.equal(findAll(box, 'Change Password…').length > 0, true);
    assert.equal(field(box, 'Current password'), undefined);
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
  });
});
