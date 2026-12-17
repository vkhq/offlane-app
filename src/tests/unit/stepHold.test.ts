// Convert PDF as a step of a workflow is held on a scan as its page is: a
// step started from What's Next? (⌘↵, Run Now) isn't run while what holds
// it is read, nor once it is held, and its button is off and says why.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { options } from 'offlane-core/tools/documents/convert-pdf/options';
import { autorunNow } from '../../renderer/toolkit/stepHold';
import { countedFiles, keptInputs, refKey } from '../../renderer/toolkit/verbs';
import { heldByScans } from '../../shared/pdf/convertNotes';
import { describedBy } from './describedBy';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler and isn't here; the
// section needs none of it.
const stub = (path: string, exports: object) => {
  const resolved = require.resolve(path);
  const module = new Module(resolved);
  module.filename = resolved;
  module.loaded = true;
  module.exports = exports;
  require.cache[resolved] = module;
};
stub('../../renderer/tools', { tools: [], configOf: async () => null });
stub('../../renderer/coreState', { useCoreAway: () => null });
// What main says of engines, toolkits and runs, which the section asks of a
// store kept by the page: none known here.
const engines = require('../../renderer/toolkit/engines');
stub('../../renderer/toolkit/engines', {
  ...engines,
  useEngineOffers: () => null,
  useLanguageChoices: () => ({ setting: null, list: undefined, adds: null }),
});
const jobs = require('../../renderer/toolkit/jobs');
stub('../../renderer/toolkit/jobs', {
  ...jobs,
  useAllJobs: () => [],
  useToolJobs: () => [],
});
const toolkits = require('../../renderer/toolkits');
stub('../../renderer/toolkits', { ...toolkits, useToolkits: () => null });

const { RunSection } =
  require('../../renderer/toolkit/RunSection') as typeof import('../../renderer/toolkit/RunSection');

describe('a step asked to run at once', () => {
  const free = { held: null, leftOut: [] };
  test('waits for its form, and for what holds it to be known', () => {
    assert.equal(autorunNow({ asked: true, ready: false, hold: free }), 'wait');
    assert.equal(autorunNow({ asked: true, ready: true, hold: null }), 'wait');
    // Its PDFs still being read.
    assert.equal(
      autorunNow({
        asked: true,
        ready: true,
        hold: { held: undefined, leftOut: [] },
      }),
      'wait',
    );
  });

  test('starts once nothing holds it', () => {
    assert.equal(autorunNow({ asked: true, ready: true, hold: free }), 'start');
  });

  test('isn’t started while a scan holds it, nor later', () => {
    const held = heldByScans([{ name: 'scan.pdf', scanned: 'all' }], 1, 'Word');
    assert.ok(held);
    assert.equal(
      autorunNow({ asked: true, ready: true, hold: { held, leftOut: [] } }),
      'drop',
    );
  });

  test('does nothing when not asked', () => {
    assert.equal(autorunNow({ asked: false, ready: true, hold: free }), 'wait');
  });
});

describe('a step’s inputs left out of its run', () => {
  const a = { source: 'tool' as const, jobId: 'job', index: 0 };
  const b = { source: 'tool' as const, jobId: 'job', index: 1 };

  test('are named by their run and place, a dropped file by its token', () => {
    assert.equal(refKey(a), 'tool:job:0');
    assert.equal(refKey({ source: 'file', token: 'abc' }), 'abc');
  });

  test('leave the others to run and be counted', () => {
    assert.deepEqual(keptInputs([a, b], [refKey(a)]), [b]);
    assert.equal(countedFiles(2, 1), 1);
  });

  test('never all of them', () => {
    assert.deepEqual(keptInputs([a], [refKey(a)]), [a]);
    assert.equal(countedFiles(1, 1), 1);
  });
});

describe('a held step’s Convert button', () => {
  test('is off, a quiet button, and says why', () => {
    const why = heldByScans([{ name: 'scan.pdf', scanned: 'all' }], 1, 'Word');
    assert.ok(why);
    const markup = renderToStaticMarkup(
      createElement(RunSection, {
        tool: { id: 'convert-pdf', name: 'Convert PDF', group: 'documents' },
        config: {
          input: { kind: 'drop', files: 'pdf' },
          options,
          action: 'Convert',
        },
        values: { format: 'Word', password: '' },
        onChange: () => {},
        onFile: () => {},
        count: 1,
        kind: 'pdf',
        locked: false,
        busy: false,
        notice: '',
        onRun: () => {},
        heldByFiles: why,
        ids: [],
      } as never),
    );
    const button = /<button[^>]*data-run-button[^>]*>/.exec(markup)?.[0] ?? '';
    assert.match(button, /aria-disabled="true"/);
    assert.equal(describedBy(markup, /<button[^>]*data-run-button[^>]*>/), why);
    // Not drawn as the main button: Make Searchable PDF is the way on.
    assert.doesNotMatch(button, /bg-ink /);
    // Said under it too.
    assert.ok(markup.includes(why));
  });

  test('held by its values instead stays the main button, and says why', () => {
    const why = 'Choose the audio to put in.';
    const markup = renderToStaticMarkup(
      createElement(RunSection, {
        tool: { id: 'convert-pdf', name: 'Convert PDF', group: 'documents' },
        config: {
          input: { kind: 'drop', files: 'pdf' },
          options,
          action: 'Convert',
          blocked: () => why,
        },
        values: { format: 'Word', password: '' },
        onChange: () => {},
        onFile: () => {},
        count: 1,
        kind: 'pdf',
        locked: false,
        busy: false,
        notice: '',
        onRun: () => {},
        ids: [],
      } as never),
    );
    const button = /<button[^>]*data-run-button[^>]*>/.exec(markup)?.[0] ?? '';
    assert.match(button, /aria-disabled="true"/);
    assert.equal(describedBy(markup, /<button[^>]*data-run-button[^>]*>/), why);
    assert.match(button, /bg-ink /);
  });
});
