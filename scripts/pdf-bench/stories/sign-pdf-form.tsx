// Sign PDF on a form: Form.pdf, whose page has a text field, a tick box, a
// drop-down and a signature field of its own. The bench doesn't read
// fields, so they are told here, with made-up ones over the empty part of
// the page: a needed e-mail field still empty (outlined), radio buttons, a
// list that takes several, a read-only field (left as the page shows it),
// and a total worked out by the form, which the panel says isn't done.
// sign-pdf-form-filled has some of them filled in, through `FormStory`.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import type { DeskItem } from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import type { SignaturesApi } from '../../../src/shared/pdf/signatures';
import type { FormField } from '../../../src/shared/pdf/text';
import type { ToolJob } from '../../../src/shared/tools';
import { SignPdf } from '../../../src/tools/pdf/sign-pdf/Screen';

const tool = {
  id: 'sign-pdf',
  name: 'Sign PDF',
  description: 'Place your signature on a PDF.',
};

/** A field's place as the reader tells it, with `over` changed. */
const field = (over: Partial<FormField>): FormField => ({
  name: 'f',
  kind: 'text',
  page: 0,
  box: [72, 100, 228, 24],
  value: '',
  choices: [],
  option: null,
  readOnly: false,
  needed: false,
  multiline: false,
  maxLength: null,
  ...over,
});

/** The fields Form.pdf has, where it draws them, and those made up. */
const told: FormField[] = [
  field({
    name: 'Form-text',
    box: [72, 178, 228, 24],
    value: 'Typed before',
    label: 'Full Name',
  }),
  field({
    name: 'Form-tick',
    kind: 'tick',
    box: [72, 222, 20, 20],
    value: true,
  }),
  field({
    name: 'Form-choice',
    kind: 'choice',
    box: [72, 258, 228, 24],
    value: 'Green',
    choices: ['Red', 'Green', 'Blue'],
  }),
  field({ name: 'Form-signature', kind: 'signature', box: [72, 302, 228, 60] }),
  field({ name: 'Email', box: [72, 390, 228, 24], needed: true }),
  ...['S', 'M', 'L'].map((option, i) =>
    field({
      name: 'Size',
      kind: 'radio',
      box: [72 + i * 40, 430, 16, 16],
      option,
    }),
  ),
  field({
    name: 'Fruit',
    kind: 'list',
    box: [72, 460, 228, 60],
    choices: ['Apple', 'Pear', 'Plum'],
    value: [],
    several: true,
  }),
  field({
    name: 'Notes',
    box: [320, 390, 200, 130],
    multiline: true,
    maxLength: 500,
  }),
  field({ name: 'Reference', box: [320, 178, 200, 24], readOnly: true }),
  field({ name: 'Total', box: [72, 540, 120, 24], calculated: true }),
];

/** window.pdf's fields for Form.pdf, as the reader would tell them. */
function tellFields() {
  window.pdf.fields = async () => told;
}

function installTools() {
  const listeners = new Set<(job: ToolJob) => void>();
  Object.assign(window, {
    tools: {
      connected: () => Promise.resolve([tool.id]),
      list: () => Promise.resolve([]),
      onJob: (listener: (job: ToolJob) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onJobRemoved: () => () => {},
      run: () => Promise.resolve([]),
      cancel: () => Promise.resolve(),
      reveal: () => Promise.resolve(),
      open: () => Promise.resolve(),
    },
    sessions: {
      save: (session: { id: string }) => Promise.resolve(session),
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(null),
      preview: () => Promise.resolve({ thumbnail: null, duration: null }),
      onChanged: () => () => {},
    },
  });
}

/** No signatures kept: the form is what this story shows. */
const signatures: SignaturesApi = {
  list: async () => ({ items: [], keeps: true, note: null }),
  picture: async () => {
    throw new Error('This signature is gone.');
  },
  add: async () => {
    throw new Error('Not on the bench.');
  },
  remove: async () => ({ items: [], keeps: true, note: null }),
};

export function FormStory({ filled = false }: { filled?: boolean }) {
  useState(() => {
    installTools();
    tellFields();
    const item: DeskItem = {
      kind: 'saved-file',
      token: 'with-form',
      name: 'Form.pdf',
      size: 0,
      type: 'application/pdf',
    };
    seedTab('', `/${tool.id}`, {
      items: [item],
      view: {
        zoom: 'width',
        place: { page: 0, y: 0.12, x: 0.5 },
        strip: false,
      },
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <SignPdf
        tool={tool}
        action="Sign"
        DeskView={Desk}
        signaturesApi={signatures}
      />
      {filled && <FillSome />}
    </MemoryRouter>
  );
}

/** Fills in a few fields as a person would, once they are drawn. */
function FillSome() {
  useState(() => {
    const timer = setInterval(() => {
      const email = document.querySelector<HTMLInputElement>(
        'input[aria-label="Email"]',
      );
      const medium = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Size: M"]',
      );
      const tick = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Form-tick"]',
      );
      if (!email || !medium || !tick) return;
      clearInterval(timer);
      // As typing does, through the setter React listens behind.
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      set.call(email, 'ada@example.com');
      email.dispatchEvent(new Event('input', { bubbles: true }));
      medium.click();
      tick.click();
      email.focus();
    }, 150);
    return null;
  });
  return null;
}

export default function SignPdfForm() {
  return <FormStory />;
}
