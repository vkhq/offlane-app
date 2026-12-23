import type { ReactNode } from 'react';

import { Canvas } from './Canvas';
import { Branches } from './StepCard';
import { StepsProvider } from './steps';
import type { Tool } from './types';

/**
 * The frame every tool page sits in: a canvas (see Canvas.tsx) with the
 * page's first stage on it, its title and description over its workflow
 * (FlowNode steps joined by FlowLinks) in a column. The tools its results
 * go on to branch out below it, side by side, and theirs below them; once
 * they are wider or taller than the window, the canvas pans. A `wide`
 * column suits a page that edits its file (Trim Video's timeline): 720 pt,
 * or in a smaller window all of it but the room kept clear at its sides
 * (see `side` in Canvas.tsx), as the canvas would cut off the rest.
 */
export function ToolLayout({
  tool,
  wide = false,
  children,
}: {
  tool: Tool;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      <StepsProvider>
        <Canvas>
          <div className="flex flex-col items-center">
            <div
              className={`flex flex-col ${wide ? 'w-180 max-w-[calc(100cqw-6rem)]' : 'w-132'}`}
            >
              <div className="pb-6 text-center">
                <h1 className="font-serif text-[26px] leading-tight font-bold">
                  {tool.name}
                </h1>
                <p className="pt-1 text-[13px] text-ink-soft">
                  {tool.description}
                </p>
              </div>
              {children}
            </div>
            <Branches parent={null} />
          </div>
        </Canvas>
      </StepsProvider>
    </main>
  );
}
