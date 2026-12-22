// SPDX-License-Identifier: GPL-3.0-or-later
// Where the focus starts on the folder's first screen, drawn as the window
// draws it, with its effects run, once main has answered with the folder
// it suggests: Cancel from Settings or Home, Change… on a first start, and
// never Use This Folder, which one stray Return would press. Also, the
// folder's Change Password… form, which forgets what was typed in it once
// a poll puts it away, and both password forms, which go to the second
// field when the two passwords typed differ.
//
// There is no browser here, so the screen is drawn into a small fake page
// with only the parts React and the screen use.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import type { OfflaneFolderApi } from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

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
    assert.match(page.body.textContent, /~\/Offlane/, 'the suggested folder');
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
    const order = tabOrder(page.body);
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
    assert.deepEqual(tabOrder(page.body), [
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
    const [change] = findAll(page.body, 'Change…');
    const [useIt] = findAll(page.body, 'Use This Folder');
    // The focus is somewhere else in the screen as Change… is pressed.
    useIt.focus();
    await press(change);
    await act(async () => {});
    assert.equal(page.activeElement, change);
    await screen.close();
  });

  test('goes back to what opened the screen once it closes', async () => {
    const opener = page.createElement('button');
    opener.textContent = 'Choose Offlane Folder…';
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

describe('two passwords that differ', () => {
  /** The input whose label is `label`, by its aria-label or its <label>,
   *  under `node`. */
  function field(node: FakeNode, label: string): FakeElement | undefined {
    const inputs = (node as FakeElement).querySelectorAll('input');
    const by = inputs.find((one) => one.getAttribute('aria-label') === label);
    if (by) return by;
    const named = findAll(node, label).find((one) => one.nodeName === 'LABEL');
    const id = named?.getAttribute('for');
    return inputs.find((one) => one.getAttribute('id') === id);
  }
  /** Calls what React gave an element for `name`. */
  async function fire(element: FakeElement, name: string, event: unknown) {
    const props = Object.entries(element).find(([key]) =>
      key.startsWith('__reactProps$'),
    )?.[1] as Record<string, ((event: unknown) => void) | undefined>;
    assert.ok(props?.[name], `the element has ${name}`);
    await act(async () => props[name]?.(event));
  }
  const typeIn = (input: FakeElement, text: string) =>
    fire(input, 'onChange', { target: { value: text } });
  /** Sends the form an element is in. */
  async function send(inside: FakeElement) {
    let form: FakeNode | null = inside;
    while (form && form.nodeName !== 'FORM') form = form.parentNode;
    assert.ok(form, 'the field is in a form');
    await fire(form as FakeElement, 'onSubmit', { preventDefault() {} });
  }
  /** Draws `element`, types the passwords and sends them; answers with
   *  the second field, and where the focus is. */
  async function differ(
    element: ReturnType<typeof createElement>,
    first: string,
    second: string,
  ) {
    const { createRoot } = await import('react-dom/client');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () => root.render(element));
    // A step is drawn over the whole page, at its top.
    const one = field(page.body, first)!;
    const two = field(page.body, second)!;
    await typeIn(one, 'a long new password');
    await typeIn(two, 'a long new passwrod');
    page.activeElement = one;
    await send(one);
    const said = page.body.textContent;
    const focused = page.activeElement;
    // What the second field is read with: why it is wrong.
    const describedBy = two.getAttribute('aria-describedby');
    const why = (page.body.querySelectorAll('p') as FakeElement[]).find(
      (one) => one.getAttribute('id') === describedBy,
    );
    const tied = {
      invalid: two.getAttribute('aria-invalid'),
      why: describedBy === null ? null : (why?.textContent ?? null),
      role: why?.getAttribute('role') ?? null,
    };
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
    return { two, said, focused, tied };
  }

  test('go to the second field on the step that sets one', async () => {
    const { PasswordScreen } =
      await import('../../renderer/settings/folder/FolderSteps');
    const { PASSWORDS_DIFFER } = await import('../../shared/offlaneFolder');
    const { two, said, focused, tied } = await differ(
      createElement(PasswordScreen, { onDone: () => {} }),
      'Password',
      'Type It Again',
    );
    assert.ok(said.includes(PASSWORDS_DIFFER));
    assert.equal(focused, two);
    assert.equal(two.selected, true);
    // Read there with why, so VoiceOver says it on the field.
    assert.deepEqual(tied, {
      invalid: 'true',
      why: PASSWORDS_DIFFER,
      role: 'alert',
    });
  });

  test('go to the second field in Settings', async () => {
    const { Password } =
      await import('../../renderer/settings/folder/OfflaneFolder');
    const { PASSWORDS_DIFFER } = await import('../../shared/offlaneFolder');
    const { two, said, focused, tied } = await differ(
      createElement(Password, {
        view: { private: 'no-password', privateWords: 'Words.' } as never,
        busy: false,
        disabled: false,
        onBusy: () => {},
        onDone: () => {},
      }),
      'New password',
      'New password again',
    );
    assert.ok(said.includes(PASSWORDS_DIFFER));
    assert.equal(focused, two);
    assert.equal(two.selected, true);
    // Read there with why, so VoiceOver says it on the field.
    assert.deepEqual(tied, {
      invalid: 'true',
      why: PASSWORDS_DIFFER,
      role: 'alert',
    });
  });

  test('leave the focus where it is for any other problem', async () => {
    const { PasswordScreen } =
      await import('../../renderer/settings/folder/FolderSteps');
    const { createRoot } = await import('react-dom/client');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(createElement(PasswordScreen, { onDone: () => {} })),
    );
    const one = field(page.body, 'Password')!;
    const two = field(page.body, 'Type It Again')!;
    // Too short, typed the same twice: the first is the one to change.
    await typeIn(one, 'ab');
    await typeIn(two, 'ab');
    page.activeElement = one;
    await send(one);
    assert.equal(page.activeElement, one);
    assert.equal(two.selected, false);
    // Nor is it marked wrong, or read with the problem.
    assert.equal(two.getAttribute('aria-invalid'), null);
    assert.equal(two.getAttribute('aria-describedby'), null);
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
  });
});

describe('Cancel on the question before the Trash', () => {
  test('gives the focus back to Move to Trash…', async () => {
    const { createRoot } = await import('react-dom/client');
    const { OldCopy } =
      await import('../../renderer/settings/folder/OfflaneFolder');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    const draw = (cancelled: number) =>
      act(async () =>
        root.render(
          createElement(OldCopy, {
            old: '~/Old/Offlane',
            disabled: false,
            trashing: false,
            cancelled,
            onKeep: () => {},
            onTrash: () => {},
          }),
        ),
      );
    // Drawn, it takes no focus of its own.
    page.activeElement = page.body;
    await draw(0);
    assert.equal(page.activeElement, page.body);
    // The question is cancelled: its Cancel goes with it.
    await draw(1);
    const [button] = findAll(box, 'Move to Trash…');
    assert.equal(page.activeElement, button);
    // Drawn again for anything else, it leaves the focus where it is.
    page.activeElement = page.body;
    await draw(1);
    assert.equal(page.activeElement, page.body);
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
  });
});
