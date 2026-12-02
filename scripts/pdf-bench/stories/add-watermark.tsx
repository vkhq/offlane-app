// Add Watermark as the app shows it, with the bench's Desk: Lease.pdf with
// "CONFIDENTIAL" across every page at 45°, a fifth strong, drawn over the
// pages as it will be written. add-watermark-picture uses a picture
// instead, on the pages typed, through `WatermarkStory`.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import type { DeskItem } from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import { AddWatermark } from '../../../src/tools/pdf/add-watermark/Screen';
import { FIRST_CHOICE } from '../../../src/tools/pdf/add-watermark/work';
import { firstPages, installTools, lease } from './add-page-numbers';

const tool = {
  id: 'add-watermark',
  name: 'Add Watermark',
  description: 'Put words or a picture faintly across the pages of a PDF.',
};

/** A made-up logo, drawn here as main would give its small picture. */
function logo(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 120;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#e5432a';
  context.beginPath();
  context.arc(60, 60, 50, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#1d2a6b';
  context.fillRect(130, 20, 100, 80);
  return canvas.toDataURL('image/png');
}

export function WatermarkStory({ picture = false }: { picture?: boolean }) {
  useState(() => {
    installTools(tool.id, picture ? logo() : null);
    const chosen: DeskItem = {
      kind: 'saved-file',
      token: 'logo-1',
      name: 'Logo.png',
      size: 0,
      type: 'image/png',
    };
    seedTab('', `/${tool.id}`, {
      items: [lease],
      watermark: picture
        ? {
            ...FIRST_CHOICE,
            mode: 'picture',
            angle: 0,
            strength: 30,
            pages: 'chosen',
            range: '1, 3-',
          }
        : { ...FIRST_CHOICE, text: 'CONFIDENTIAL' },
      ...(picture && { picture: chosen }),
      view: firstPages,
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <AddWatermark tool={tool} action="Add Watermark" DeskView={Desk} />
    </MemoryRouter>
  );
}

export default function AddWatermarkStory() {
  return <WatermarkStory />;
}
