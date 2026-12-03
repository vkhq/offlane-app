// Sign PDF's screen as the app shows it, with the bench's Desk: Lease.pdf
// with two kept signatures in the panel, and a signature, initials and a
// tick already placed. Page 1 has made-up words under it ("Signature:" and
// a rule, "Date:"), which the bench's pages don't draw, so the lines to
// sign on can be seen to glow. sign-pdf-carry picks the signature up and
// holds it over the line, snapped; sign-pdf-none has nothing kept or
// placed yet; sign-pdf-date has a blue date and a line of text placed too,
// the date chosen so the panel shows it; sign-pdf-typing is typing in the
// text, all through `SignStory`.

import { useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import type { DeskItem } from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import type { Thing } from 'offlane-core/shared/pdf/place';
import { formatDay } from 'offlane-core/shared/pdf/typing';
import type {
  SignatureInfo,
  SignatureList,
  SignaturesApi,
} from 'offlane-core/shared/pdf/signatures';
import type { PageText, Word } from 'offlane-core/shared/pdf/text';
import type { ToolJob } from 'offlane-core/shared/tools';
import { SignPdf } from '../../../src/tools/pdf/sign-pdf/Screen';
import { markOf } from '../../../src/tools/pdf/sign-pdf/work';

const tool = {
  id: 'sign-pdf',
  name: 'Sign PDF',
  description: 'Place your signature on a PDF.',
};

const SIGNATURE = '1'.repeat(32);
const INITIALS = '2'.repeat(32);

/** A made-up signature drawn as a PNG here, as main gives them. */
function drawn(width: number, height: number, path: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.strokeStyle = '#1d2a6b';
  context.lineWidth = 6;
  context.lineCap = 'round';
  context.stroke(new Path2D(path));
  return canvas.toDataURL('image/png');
}

const kept: SignatureInfo[] = [
  {
    id: SIGNATURE,
    label: 'Signature',
    kind: 'drawn',
    made: 0,
    width: 600,
    height: 200,
    kept: true,
  },
  {
    id: INITIALS,
    label: 'Initials',
    kind: 'drawn',
    made: 0,
    width: 240,
    height: 160,
    kept: true,
  },
];

/** window.signatures as the bench has it: kept in memory. */
function signaturesApi(none: boolean): SignaturesApi {
  let items = none ? [] : [...kept];
  const pictures = new Map([
    [
      SIGNATURE,
      drawn(
        600,
        200,
        'M20 140 C80 20 120 20 100 120 S160 180 200 100 S260 40 280 120 S340 160 380 80 S460 60 480 120 S540 140 580 60',
      ),
    ],
    [
      INITIALS,
      drawn(
        240,
        160,
        'M20 120 L60 30 L90 120 M40 84 L80 84 M120 120 C120 40 190 30 180 70 C170 100 130 90 140 80 C190 80 220 110 180 130 C160 140 130 130 120 120',
      ),
    ],
  ]);
  const list = (): SignatureList => ({ items, keeps: true, note: null });
  return {
    list: async () => list(),
    picture: async (id) => {
      const url = pictures.get(id);
      if (!url) throw new Error('This signature is gone.');
      return url;
    },
    add: async (signature) => {
      const blob = new Blob([new Uint8Array(signature.png)], {
        type: 'image/png',
      });
      const url = await new Promise<string>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result));
        reader.readAsDataURL(blob);
      });
      const bitmap = await createImageBitmap(blob);
      const info: SignatureInfo = {
        id: crypto.randomUUID().replaceAll('-', ''),
        label: signature.label || 'Signature',
        kind: signature.kind,
        made: Date.now(),
        width: bitmap.width,
        height: bitmap.height,
        kept: signature.keep,
      };
      bitmap.close();
      pictures.set(info.id, url);
      items = [...items, info];
      return info;
    },
    remove: async (id) => {
      items = items.filter((info) => info.id !== id);
      return list();
    },
  };
}

/** Made-up words on the first page, where a contract has its lines. */
const madeUp: Word[] = [
  ['Signature:', 72, 640, 58],
  ['________________________', 134, 640, 170],
  ['Date:', 340, 640, 30],
].map(([text, x, y, w], i) => ({
  text: text as string,
  box: [x as number, y as number, w as number, 14],
  line: 900 + (i === 2 ? 1 : 0),
  block: 9,
  hyphen: false,
}));

/** window.pdf's words, with the made-up ones added to the first page. */
function addWords() {
  const text = window.pdf.text.bind(window.pdf);
  window.pdf.text = async (id, page): Promise<PageText> => {
    const read = await text(id, page);
    return page === 0 ? { ...read, words: [...read.words, ...madeUp] } : read;
  };
}

/** window.tools and History's store, as other stories have them. */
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

const placed: Thing[] = [
  {
    id: 't1',
    kind: 'picture',
    picture: SIGNATURE,
    name: 'Signature',
    page: 0,
    box: [136, 610, 120, 40],
  },
  {
    id: 't2',
    kind: 'picture',
    picture: INITIALS,
    name: 'Initials',
    page: 1,
    box: [500, 776, 42, 28],
  },
  { id: 't3', kind: 'tick', page: 1, box: [72, 120, 14, 14] },
];

/** A date after "Date:" and a line of text under the signature. */
const typed: Thing[] = [
  {
    id: 't4',
    kind: 'text',
    name: 'Date',
    // As this browser writes it, as the panel's menu will.
    text: formatDay('2026-12-02', 'medium'),
    size: 12,
    colour: 'blue',
    date: { day: '2026-12-02', style: 'medium' },
    page: 0,
    box: [376, 638, 72, 14.4],
  },
  {
    id: 't5',
    kind: 'text',
    text: 'For and on behalf of the Tenant',
    size: 10,
    page: 0,
    box: [136, 660, 152, 12],
  },
];

export function SignStory({
  none = false,
  carry = false,
  texts,
}: {
  /** Nothing kept or placed yet. */
  none?: boolean;
  /** The signature picked up and held over the line. */
  carry?: boolean;
  /** A date and text placed too: the date chosen, or the text typed in. */
  texts?: 'date' | 'typing';
}) {
  const [api] = useState(() => {
    installTools();
    addWords();
    const item: DeskItem = {
      kind: 'saved-file',
      token: 'text-12',
      name: 'Lease.pdf',
      size: 0,
      type: 'application/pdf',
    };
    seedTab('', `/${tool.id}`, {
      items: [item],
      // Lease.pdf as the bench makes it: its size, and twelve pages.
      ...(!none && {
        placed: {
          mark: markOf('Lease.pdf', 3_356, 12),
          things: texts ? [...placed, ...typed] : placed,
        },
      }),
      view: {
        zoom: 'width',
        place: { page: 0, y: 0.55, x: 0.5 },
        strip: false,
      },
    });
    return signaturesApi(none);
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <SignPdf tool={tool} action="Sign" DeskView={Desk} signaturesApi={api} />
      {carry && <Carry />}
      {texts && (
        <Choose id={texts === 'date' ? 't4' : 't5'} type={texts === 'typing'} />
      )}
    </MemoryRouter>
  );
}

/** Picks the signature up from the panel and holds it over the line, as
 *  a pointer would. */
function Carry() {
  useEffect(() => {
    const timer = setInterval(() => {
      const tile = document.querySelector<HTMLButtonElement>(
        'button[title="Place Signature"]',
      );
      const page = document.querySelector<HTMLElement>(
        '[aria-roledescription="pages"] [role="group"]',
      );
      if (!tile || !page) return;
      if (tile.getAttribute('aria-pressed') !== 'true') {
        tile.click();
        return;
      }
      clearInterval(timer);
      // Over the rule after "Signature:": about 190 points in and 640
      // down, at the page's scale.
      const rect = page.getBoundingClientRect();
      const scale = rect.width / 595;
      const layer = page.parentElement!.lastElementChild!;
      layer.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: rect.left + 200 * scale,
          clientY: rect.top + 640 * scale,
        }),
      );
    }, 150);
    return () => clearInterval(timer);
  }, []);
  return null;
}

/** Chooses a thing on the page, as a click would; with `type`, types in
 *  it, as a double click does. */
function Choose({ id, type }: { id: string; type: boolean }) {
  useEffect(() => {
    const timer = setInterval(() => {
      const thing = document.querySelector<HTMLElement>(`[data-thing="${id}"]`);
      if (!thing) return;
      clearInterval(timer);
      thing.focus();
      if (type)
        thing.firstElementChild?.dispatchEvent(
          new MouseEvent('dblclick', { bubbles: true }),
        );
    }, 150);
    return () => clearInterval(timer);
  }, [id, type]);
  return null;
}

export default function SignPdfStory() {
  return <SignStory />;
}
