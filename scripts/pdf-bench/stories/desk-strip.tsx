// A Desk after its main button was pressed: its Board kept with the tab,
// the run through a stand-in for the tool queue, and the strip along the
// bottom saying how it went. The other desk-strip-* stories show it under
// way, with several files made, and failed, through `RunStory`.

import { useEffect, useRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import {
  Board,
  SizeSlider,
  useThumbHeight,
} from '../../../src/renderer/pdf/board/Board';
import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { MainButton, SaveAs } from '../../../src/renderer/pdf/desk/Panel';
import { Strip } from '../../../src/renderer/pdf/desk/Strip';
import {
  useDeskBoard,
  useDeskRun,
} from '../../../src/renderer/pdf/desk/useDeskRun';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab, useTabState } from '../../../src/renderer/tabState';
import { counted } from 'offlane-core/shared/pdf/desk';
import type { ToolJob } from 'offlane-core/shared/tools';

/** How the stand-in queue ends the run. */
export type Outcome = 'done' | 'several' | 'working' | 'failed';

const tool = {
  id: 'organize-pdf',
  name: 'Organize PDF',
  description: 'Reorder and rotate the pages of a PDF.',
};

/** window.tools as the bench has it: a run is ended as the story says,
 *  a moment after it starts, as the queue would tell the page. */
function installTools(outcome: Outcome) {
  const listeners = new Set<(job: ToolJob) => void>();
  const tell = (job: ToolJob) => {
    for (const listener of listeners) listener(job);
  };
  let next = 0;
  const tools = {
    connected: () => Promise.resolve([tool.id]),
    list: () => Promise.resolve([]),
    onJob: (listener: (job: ToolJob) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onJobRemoved: () => () => {},
    run: (toolId: string, request: { files: DeskItem[] }) => {
      const job: ToolJob = {
        id: `bench-job-${++next}`,
        toolId,
        input: request.files[0]?.name ?? 'Lease.pdf',
        status: 'running',
        progress: 0,
        outputs: [],
        createdAt: Date.now(),
      };
      setTimeout(() => {
        if (outcome === 'working') tell({ ...job, progress: 40 });
        else if (outcome === 'failed') {
          tell({
            ...job,
            status: 'failed',
            progress: null,
            error: 'This PDF was moved or deleted. Choose it again.',
          });
        } else {
          tell({
            ...job,
            status: 'done',
            progress: 100,
            outputs:
              outcome === 'several'
                ? ['Lease-1.pdf', 'Lease-2.pdf', 'Lease-3.pdf']
                : ['Lease-organized.pdf'],
            note:
              outcome === 'done'
                ? 'Tags for screen readers weren’t kept.'
                : undefined,
          });
        }
      }, 50);
      return Promise.resolve([job]);
    },
    cancel: () => Promise.resolve(),
    reveal: () => Promise.resolve(),
    open: () => Promise.resolve(),
  };
  // History's store: the bench keeps nothing, but a session saves as it
  // would in the app.
  const sessions = {
    save: (session: { id: string }) => Promise.resolve(session),
    list: () => Promise.resolve([]),
    get: () => Promise.resolve(null),
    preview: () => Promise.resolve({ thumbnail: null, duration: null }),
    onChanged: () => () => {},
  };
  Object.assign(window, { tools, sessions });
}

export function RunStory({ outcome }: { outcome: Outcome }) {
  useState(() => {
    installTools(outcome);
    seedTab('', `/${tool.id}`, {
      items: [
        {
          kind: 'saved-file',
          token: 'text-12',
          name: 'Lease.pdf',
          size: 0,
          type: 'application/pdf',
        },
      ],
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host />
    </MemoryRouter>
  );
}

function Host() {
  const documents = useDocuments({ single: true });
  const board = useDeskBoard({ documents });
  const desk = useDeskRun({
    tool,
    documents,
    choices: [],
    summary: board.history
      ? counted(board.history.now.pages.length, 'page')
      : '',
    unsaved: board.unsaved,
    work: board.work,
    onSaved: board.saved,
  });
  const [height, setHeight] = useThumbHeight();
  const [name, setName] = useTabState('name', '');
  const pages = board.history?.now.pages.length ?? 0;

  // The story presses the main button once, as soon as there is a Board.
  const pressed = useRef(false);
  useEffect(() => {
    if (pressed.current || !board.history) return;
    pressed.current = true;
    void desk.run({
      values: { plan: '{}', name },
      password: 'password',
      detail: counted(pages, 'page'),
    });
  });

  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        zoom={<SizeSlider height={height} onHeight={setHeight} />}
        history={board.bar}
        holding={board.unsaved || desk.working}
        work={
          board.history && (
            <Board
              board={board.history.now}
              docs={documents.infos}
              height={height}
              onHeight={setHeight}
              onBoard={board.setBoard}
              onCommand={board.command}
              onUndo={() => board.bar?.onUndo()}
              onRedo={() => board.bar?.onRedo()}
              label="Pages of Lease"
            />
          )
        }
        panel={
          <SaveAs
            value={name}
            onChange={setName}
            placeholder="Lease-organized"
          />
        }
        main={
          <MainButton
            label={`Save ${counted(pages, 'Page')}`}
            onPress={async () => {
              await desk.run({
                values: { plan: '{}', name },
                password: 'password',
                detail: counted(pages, 'page'),
              });
            }}
          />
        }
        strip={<Strip run={desk} toolId={tool.id} />}
      />
    </div>
  );
}

export default function DeskStrip() {
  return <RunStory outcome="done" />;
}
