// Images to PDF's screen as the app shows it, with the bench's Desk: five
// pictures of different shapes on sheets that fit them. The other
// images-to-pdf-* stories show them on A4 with a margin, and the empty
// drop zone, through `PicturesStory`.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { seedTab } from '../../../src/renderer/tabState';
import type { ToolJob } from 'offlane-core/shared/tools';
import { ImagesToPdf } from '../../../src/tools/pdf/images-to-pdf/Screen';

const tool = {
  id: 'images-to-pdf',
  name: 'Images to PDF',
  description: 'Combine images into a single PDF document.',
};

/** The pictures the story is given: a name, a shape, and colours to draw
 *  it in. */
const samples = [
  {
    token: 'beach',
    name: 'Beach.jpg',
    size: [640, 480],
    colours: ['#7fc8f8', '#f3d9a4'],
  },
  {
    token: 'receipt',
    name: 'Receipt.heic',
    size: [240, 480],
    colours: ['#ffffff', '#d8d8d8'],
  },
  {
    token: 'chart',
    name: 'Chart.png',
    size: [480, 480],
    colours: ['#2a9d8f', '#e9c46a'],
  },
  {
    token: 'panorama',
    name: 'Panorama.jpg',
    size: [640, 240],
    colours: ['#264653', '#e76f51'],
  },
  {
    token: 'portrait',
    name: 'Portrait.webp',
    size: [360, 480],
    colours: ['#6d597a', '#eaac8b'],
  },
] as const;

/** A small picture of a sample, as main would make one: drawn here. */
function drawn(sample: (typeof samples)[number]): string {
  const [width, height] = sample.size;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const fill = context.createLinearGradient(0, 0, width, height);
  fill.addColorStop(0, sample.colours[0]);
  fill.addColorStop(1, sample.colours[1]);
  context.fillStyle = fill;
  context.fillRect(0, 0, width, height);
  // A mark in its top left corner, so which way up it is shows.
  context.fillStyle = '#e5432a';
  context.fillRect(width * 0.08, height * 0.08, width * 0.2, height * 0.12);
  context.fillStyle = 'rgba(0,0,0,0.55)';
  context.font = `${Math.round(height / 9)}px sans-serif`;
  context.fillText(
    sample.name.replace(/\..+$/, ''),
    width * 0.08,
    height * 0.85,
  );
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** window.tools and window.sessions as the bench has them: nothing is
 *  run or kept, and each sample's small picture is drawn here. */
function install() {
  const pictures = new Map(
    samples.map((sample) => [sample.token, drawn(sample)]),
  );
  const tools = {
    connected: () => Promise.resolve([tool.id]),
    list: () => Promise.resolve([] as ToolJob[]),
    onJob: () => () => {},
    onJobRemoved: () => () => {},
    run: () => Promise.resolve([] as ToolJob[]),
    cancel: () => Promise.resolve(),
    reveal: () => Promise.resolve(),
    open: () => Promise.resolve(),
  };
  const sessions = {
    save: (session: { id: string }) => Promise.resolve(session),
    list: () => Promise.resolve([]),
    get: () => Promise.resolve(null),
    preview: (token: string) =>
      Promise.resolve({
        thumbnail: pictures.get(token) ?? null,
        duration: null,
      }),
    onChanged: () => () => {},
  };
  Object.assign(window, { tools, sessions });
}

export function PicturesStory({
  count = samples.length,
  values = {},
}: {
  count?: number;
  /** What the tab holds besides the pictures: the panel's choices. */
  values?: Record<string, unknown>;
}) {
  useState(() => {
    install();
    seedTab('', `/${tool.id}`, {
      items: samples.slice(0, count).map((sample) => ({
        kind: 'saved-file',
        token: sample.token,
        name: sample.name,
        size: 1_200_000,
        type: 'image/jpeg',
      })),
      ...values,
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <div className="flex h-full">
        <ImagesToPdf tool={tool} action="Make PDF" DeskView={Desk} />
      </div>
    </MemoryRouter>
  );
}

export default function ImagesToPdfStory() {
  return <PicturesStory />;
}
