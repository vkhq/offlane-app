// Remove Background with three pictures: the Engine option first in its
// bar, the background, crop and format after, and the preview of the
// first picture before the button, as it is and cut out, with the handle
// between. window.tools.makePreview answers with a pair drawn here,
// standing in for the one the image worker writes from the Mac's cut-out,
// after a moment, as main would. remove-background-colour shows a colour
// chosen, and JPEG refused with nothing behind the subject.

import { useState } from 'react';

import {
  type EngineView,
  type EnginesApi,
  engineOffers,
} from '../../../src/shared/engines';
import type { MacState } from '../../../src/shared/helper/reasons';
import type { SavedFile } from '../../../src/shared/types';
import RemoveBackground from '../../../src/tools/images/remove-background/page';
import { MacStory, madeUpMac } from './mac-reason';

/** The tool, as its manifest says (a manifest brings its banner, which
 *  the bench doesn't serve). */
export const removeBackgroundTool = {
  id: 'remove-background',
  name: 'Remove Background',
  description: 'Cut the subject out of a photo automatically.',
  needs: ['subject' as const],
};

/** A saved file as a tab holds one. */
const saved = (token: string, name: string): SavedFile => ({
  kind: 'saved-file',
  token,
  name,
  size: 0,
  type: 'image/jpeg',
});

/** A made-up photo, its subject a round figure, and the same cut out, side
 *  by side in one PNG, as the image worker writes a preview. */
async function madeUpPair(background: string | null): Promise<Uint8Array> {
  const width = 1024;
  const height = 768;
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  // The photo: a garden behind someone.
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#9cc3e6');
  sky.addColorStop(0.55, '#d8e4c0');
  sky.addColorStop(1, '#5d7d3c');
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#3f6a2a';
  for (let x = 40; x < width; x += 140) {
    context.beginPath();
    context.arc(x, height * 0.62, 90, 0, Math.PI * 2);
    context.fill();
  }
  const subject = (left: number) => {
    context.fillStyle = '#c0504d';
    context.beginPath();
    context.ellipse(
      left + width / 2,
      height * 0.78,
      190,
      230,
      0,
      0,
      Math.PI * 2,
    );
    context.fill();
    context.fillStyle = '#e8b48a';
    context.beginPath();
    context.arc(left + width / 2, height * 0.36, 110, 0, Math.PI * 2);
    context.fill();
  };
  subject(0);
  // The cut-out: nothing, or the background, behind the same subject.
  if (background) {
    context.fillStyle = background;
    context.fillRect(width, 0, width, height);
  }
  context.save();
  context.beginPath();
  context.rect(width, 0, width, height);
  context.clip();
  subject(width);
  context.restore();
  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((made) => resolve(made!), 'image/png'),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** What the Background option holds, as the stand-in draws it. */
function backgroundOf(values: Record<string, unknown>): string | null {
  switch (values.background) {
    case 'White':
      return '#ffffff';
    case 'Black':
      return '#000000';
    case 'Colour…':
      return String(values.colour);
    default:
      return null;
  }
}

export function RemoveBackgroundStory({
  values,
  state = madeUpMac(),
}: {
  values?: Record<string, unknown>;
  state?: MacState;
}) {
  useState(() => {
    const view: EngineView = {
      [removeBackgroundTool.id]: engineOffers(
        'subject',
        removeBackgroundTool.name,
        {
          mac: state,
          part: () => null,
          installed: () => null,
          toolkit: () => null,
        },
      ),
    };
    const engines: EnginesApi = {
      view: () => Promise.resolve(view),
      onChanged: () => () => {},
    };
    Object.assign(window, { engines });
    // After the story's own window.tools is in place, its preview too.
    queueMicrotask(() => {
      const tools = (window as unknown as { tools: Record<string, unknown> })
        .tools;
      Object.assign(tools, {
        makePreview: async (
          _id: string,
          _tool: string,
          _media: unknown,
          chosen: Record<string, unknown>,
        ) => {
          const bytes = await madeUpPair(backgroundOf(chosen));
          await new Promise((resolve) => setTimeout(resolve, 300));
          return { bytes, size: bytes.byteLength };
        },
        cancelPreview: () => Promise.resolve(),
        onPreviewProgress: () => () => {},
      });
    });
    return null;
  });
  return (
    <MacStory
      tool={removeBackgroundTool}
      Page={RemoveBackground}
      state={state}
      files={[]}
      seed={{
        items: [
          saved('garden', 'Garden.jpg'),
          saved('beach', 'Beach.jpg'),
          saved('studio', 'Studio.jpg'),
        ],
        ...(values && { values }),
      }}
    />
  );
}

export default function RemoveBackgroundPreview() {
  return <RemoveBackgroundStory />;
}
