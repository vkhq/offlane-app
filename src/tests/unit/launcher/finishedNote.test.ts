// A run's note on where its result was saved, as the launcher and Settings
// draw it: whole on the run's card, after the title on its Just Finished
// row, and in the help under Save Results; and what the card's title opens.
// Drawn to markup, as each page would draw it before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  FINISHED_LABELS,
  type FinishedRun,
  finishedItem,
} from 'offlane-core/shared/launcher/finished';
import {
  type QuickJob,
  quickJobTitles,
} from 'offlane-core/shared/launcher/quickJobs';
import type { LauncherSettingsState } from 'offlane-core/shared/launcher/types';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the list is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

// Settings › Launcher draws the tools' pages too; Save Results needs only
// its menu, drawn here as a plain one.
const settingsPath =
  require.resolve('../../../renderer/components/LauncherSettings');
const settings = new Module(settingsPath);
settings.filename = settingsPath;
settings.loaded = true;
settings.exports = {
  Select: ({ label }: { label: string }) =>
    createElement('select', { 'aria-label': label }),
};
require.cache[settingsPath] = settings;

const { ResultList, spokenList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');
const { JobCards } =
  require('../../../renderer/launcher/JobCards') as typeof import('../../../renderer/launcher/JobCards');
const { LauncherChoices } =
  require('../../../renderer/components/LauncherChoices') as typeof import('../../../renderer/components/LauncherChoices');

const NOTE =
  'Saved in the Download Folder, so it isn’t deleted with the original.';

const run = (state: 'done' | 'failed', over: Partial<FinishedRun> = {}) =>
  finishedItem({
    id: '0b6f3c56-1f3e-4c8e-9d2a-5e7f8a9b0c1d',
    title: 'Made GIF of Screen Recording 2026-12-05 at 10.41.09.mov',
    detail: NOTE,
    state,
    made: state === 'done' ? 1 : 0,
    endedAt: 0,
    carded: false,
    seen: false,
    retry: false,
    ...over,
  });

const drawRows = (items = [run('done')]) =>
  renderToStaticMarkup(
    createElement(ResultList, {
      sections: [{ heading: 'Just Finished', items }],
      selected: 0,
      onSelect: () => {},
      onRun: () => {},
    }),
  );

/** The opening tag of the span whose text is `text`. */
const spanOf = (markup: string, text: string) =>
  [...markup.matchAll(/<span([^>]*)>([^<]*)<\/span>/g)].find(
    ([, , inner]) => inner === text,
  )?.[1];

describe('a run’s note on its Just Finished row', () => {
  test('the title stays in view, and only the note after it is cut', () => {
    const markup = drawRows();
    const title = spanOf(
      markup,
      'Made GIF of Screen Recording 2026-12-05 at 10.41.09.mov',
    );
    const note = spanOf(markup, NOTE);
    assert.ok(title && note, 'the title and the note are both drawn');
    assert.match(title, /\bshrink-0\b/);
    assert.match(note, /\bmin-w-0\b/);
    assert.match(note, /\btruncate\b/);
    assert.doesNotMatch(note, /\bshrink-0\b/);
    assert.ok(markup.indexOf(NOTE) > markup.indexOf('Made GIF of'));
  });

  test('“Result” isn’t read aloud after the note, but “Failed” is', () => {
    const done = spanOf(drawRows([run('done')]), 'Result');
    assert.ok(done !== undefined, '“Result” is still shown');
    assert.match(done, /aria-hidden="true"/);
    const failed = spanOf(drawRows([run('failed')]), 'Failed');
    assert.ok(failed !== undefined, '“Failed” is shown');
    assert.doesNotMatch(failed, /aria-hidden/);
  });

  test('a run that saved nothing says so in the core’s word, never “Failed”', () => {
    // Compress PDF on a file already as small as it gets: done, with
    // nothing made.
    const item = run('done', {
      title: 'Compressed small.pdf',
      detail: 'Already as small as it gets.',
      made: 0,
      nothing: true,
    });
    assert.equal(item.label, FINISHED_LABELS.nothing);
    const markup = drawRows([item]);
    assert.doesNotMatch(markup, /Failed/);
    const label = spanOf(markup, FINISHED_LABELS.nothing);
    assert.ok(label !== undefined, 'its word is shown');
    // How it ended isn't plain from its place, so it is read too.
    assert.doesNotMatch(label, /aria-hidden/);
    assert.ok(
      spanOf(
        markup,
        'Compressed small.pdf, Already as small as it gets, Nothing Saved',
      ) !== undefined,
      'its name, as read, says so',
    );
  });

  test('its parts are read with no full stop before a comma', () => {
    assert.equal(
      spokenList([
        'Compressed a.pdf',
        'Already as small as it gets.',
        'Nothing Saved',
      ]),
      'Compressed a.pdf, Already as small as it gets, Nothing Saved',
    );
    // The last part keeps its own stop; an ellipsis isn't a stop; parts
    // left out add no comma.
    assert.equal(
      spokenList(['Converted a.md', undefined, 'Saved as b.docx.']),
      'Converted a.md, Saved as b.docx.',
    );
    assert.equal(spokenList(['Working…', 'Result']), 'Working…, Result');
    assert.equal(spokenList(['Wait...', 'Result']), 'Wait..., Result');
  });

  test('a run with only some of its results left is a result, saying what is left', () => {
    const item = run('done', {
      title: 'Compressed 2 files',
      detail: '1 of 2 files left',
      made: 1,
    });
    const markup = drawRows([item]);
    assert.ok(spanOf(markup, '1 of 2 files left') !== undefined);
    assert.ok(spanOf(markup, 'Result') !== undefined);
    assert.doesNotMatch(markup, /Failed/);
  });

  test('whatever the core calls a run’s end is what the row says', () => {
    // A word this app doesn't know yet is drawn as the core sent it.
    const markup = drawRows([{ ...run('done'), label: 'Stopped Early' }]);
    assert.ok(spanOf(markup, 'Stopped Early') !== undefined);
    assert.equal(spanOf(markup, 'Result'), undefined);
  });

  test('other rows keep their kind read aloud', () => {
    const markup = drawRows([
      { id: 'app:safari', source: 'app', title: 'Safari', actions: ['open'] },
    ]);
    const kind = spanOf(markup, 'Application');
    assert.ok(kind !== undefined);
    assert.doesNotMatch(kind, /aria-hidden/);
  });
});

describe('a run’s note on its card', () => {
  test('the note wraps onto as many lines as it needs, and is there whole', () => {
    const job: QuickJob = {
      id: 'job-1',
      toolId: 'make-gif',
      label: 'Screen Recording.mov',
      title: 'Made GIF of Screen Recording.mov',
      detail: NOTE,
      state: 'done',
      progress: null,
      made: 1,
      endedAt: 0,
    };
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: [job],
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    const line = [...markup.matchAll(/<p([^>]*)>([^<]*)<\/p>/g)].find(
      ([, , inner]) => inner === NOTE,
    )?.[1];
    assert.ok(line, 'the whole note is drawn');
    assert.doesNotMatch(line, /\bline-clamp-\d\b|\btruncate\b/);
    // A word wider than the card, as a file's name can be, breaks onto the
    // next line rather than running off the card.
    assert.match(line, /\bbreak-words\b/);
  });

  test('its title is named for what it opens: the run’s tab in Offlane', () => {
    const job: QuickJob = {
      id: 'job-2',
      toolId: 'convert-pdf',
      label: 'notes.pdf',
      title: 'Converted notes.pdf',
      detail: NOTE,
      state: 'done',
      progress: null,
      made: 1,
      endedAt: 0,
      opens: true,
    };
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: [job],
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    assert.match(
      markup,
      /<button[^>]*data-title="true"[^>]*aria-label="Converted notes.pdf: Open in Offlane"/,
    );
    assert.doesNotMatch(markup, /History/);
    // Named as the core names the button that opens a run's tab, so the two
    // can't drift apart.
    assert.ok(
      markup.includes(
        `aria-label="Converted notes.pdf: ${quickJobTitles.session}"`,
      ),
    );
  });
});

describe('a run card, as VoiceOver reads it', () => {
  const job = (id: string, title: string): QuickJob => ({
    id,
    toolId: 'rotate-image',
    label: 'photo.jpg',
    title,
    detail: 'Saved as photo-rotated.jpg (2 MB).',
    state: 'done',
    progress: null,
    made: 1,
    endedAt: 0,
  });
  const markup = (jobs: QuickJob[]) =>
    renderToStaticMarkup(
      createElement(JobCards, {
        jobs,
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );

  test('is a group named by its title', () => {
    assert.match(
      markup([job('job-1', 'Rotated photo.jpg')]),
      /<div data-job="job-1"[^>]*role="group" aria-label="Rotated photo.jpg"/,
    );
  });

  test('its Dismiss says which card it takes away, its words still Dismiss', () => {
    const html = markup([job('job-1', 'Rotated photo.jpg')]);
    assert.match(
      html,
      new RegExp(
        `<button[^>]*data-says="${quickJobTitles.dismiss}"[^>]*aria-label="${quickJobTitles.dismiss} Rotated photo.jpg"[^>]*>${quickJobTitles.dismiss}</button>`,
      ),
    );
    // Its other buttons keep their own names.
    assert.doesNotMatch(html, /aria-label="Show in Finder/);
  });
});

describe('Settings › Launcher › Save Results', () => {
  test('its help names captures and screen recordings among what always goes to the Download Folder', () => {
    const state = {
      returnOnFile: 'open',
      saveResults: 'beside',
      justNow: true,
      confirmSeconds: 2,
      decimalSeparator: 'system',
    } as LauncherSettingsState;
    const markup = renderToStaticMarkup(
      createElement(LauncherChoices, { state, save: () => {} }),
    );
    assert.match(
      markup,
      /captures and screen recordings, which Offlane deletes after a while, always go to the Download Folder/,
    );
  });
});
