import { useMemo, useState } from 'react';

import type { GrantOutputs } from 'offlane-core/shared/core/grants';
import { catalog, groups } from 'offlane-core/shared';
import type { AppKey, PickedFolder } from '../../../shared/connectedApps';
import { Switch } from '../../components/settingsParts';
import { X } from '../../components/icons';
import { Sheet, cancelButton } from '../../engines/Sheet';
import { offeredCatalog, offeredGroups } from '../../tools/appTools';
import { goButton, iconButton, smallButton } from '../../toolkit/styles';
import { listWords, neverOffered, tickedTools, toolChoices } from './choices';

// Add an AI App: what the person calls it, which tools it may run, which
// folders it may read from and where its results go. Tools that only read
// files and save new ones start ticked; the rest start off, and the few no
// AI app may ever run aren't offered. Folders come from the system's own
// dialog, shown by main; the page holds only their tokens. A tool whose
// page is still to come isn't offered, as the app doesn't list it.

const choices = toolChoices(
  offeredCatalog(catalog),
  offeredGroups(groups, catalog),
);
const never = neverOffered(offeredCatalog(catalog));

/** The heading over each part of the form. */
const partTitle = 'pt-2 text-[12px] font-semibold text-ink-soft';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** One of the two places results can go. */
function OutputChoice({
  value,
  chosen,
  label,
  note,
  onChoose,
}: {
  value: GrantOutputs;
  chosen: GrantOutputs;
  label: string;
  note: string;
  onChoose: (value: GrantOutputs) => void;
}) {
  return (
    <label className="flex items-start gap-2.5">
      <input
        type="radio"
        name="connected-app-outputs"
        value={value}
        checked={chosen === value}
        onChange={() => onChoose(value)}
        className="mt-0.5 accent-accent"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-ink">{label}</span>
        <span className="block text-xs text-ink-soft">{note}</span>
      </span>
    </label>
  );
}

export function AddAppSheet({
  onAdded,
  onClose,
}: {
  onAdded: (made: AppKey) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [tools, setTools] = useState(() => new Set(tickedTools(choices)));
  const [folders, setFolders] = useState<PickedFolder[]>([]);
  const [outputs, setOutputs] = useState<GrantOutputs>('subfolder');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const toggle = (id: string, on: boolean) =>
    setTools((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const addFolder = async () => {
    setError('');
    try {
      const picked = await window.connectedApps.chooseFolder();
      if (!picked) return;
      setFolders((was) =>
        was.some((folder) => folder.label === picked.label)
          ? was
          : [...was, picked],
      );
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      onAdded(
        await window.connectedApps.add({
          name,
          tools: [...tools],
          folders: folders.map((folder) => folder.token),
          outputs,
        }),
      );
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };

  const shownName = name.trim() || 'the app';
  const count = useMemo(() => tools.size, [tools]);

  return (
    <Sheet
      titleId="add-ai-app"
      title="Add an AI App"
      held={busy}
      onClose={onClose}
      footer={
        <>
          <p
            role="status"
            className="min-w-0 flex-1 truncate text-xs text-brand-text"
          >
            {error}
          </p>
          <button type="button" onClick={onClose} className={cancelButton}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || name.trim() === ''}
            onClick={() => void add()}
            className={goButton}
          >
            Add App
          </button>
        </>
      }
    >
      <p className="text-[13px] text-ink-soft">
        An AI app such as Claude can run the tools you choose here, on files in
        the folders you choose. It never sees your History, your settings or the
        launcher. You can revoke it at any time.
      </p>

      <label className="flex flex-col gap-1">
        <span className={partTitle}>Name</span>
        <input
          type="text"
          autoFocus
          value={name}
          maxLength={64}
          placeholder="Claude Desktop"
          onChange={(event) => setName(event.target.value)}
          className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50"
        />
      </label>

      <div className="flex flex-col gap-1">
        <p className={partTitle}>Folders</p>
        <p className="text-xs text-ink-soft">
          It can use files only in these folders. Hidden files, your Library and
          folders of keys are never let out, even inside them.
        </p>
        {folders.length === 0 ? (
          <p className="py-1 text-[13px] text-ink-faint">No folders yet</p>
        ) : (
          <ul className="flex flex-col">
            {folders.map((folder) => (
              <li key={folder.token} className="flex h-8 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  {folder.label}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${folder.label}`}
                  onClick={() =>
                    setFolders((was) =>
                      was.filter((each) => each.token !== folder.token),
                    )
                  }
                  className={iconButton}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <button
            type="button"
            onClick={() => void addFolder()}
            className={smallButton}
          >
            Add Folder…
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className={partTitle}>Results</p>
        <OutputChoice
          value="subfolder"
          chosen={outputs}
          label="In a Folder of Its Own"
          note={`Offlane › ${shownName}, in your download folder.`}
          onChoose={setOutputs}
        />
        <OutputChoice
          value="beside"
          chosen={outputs}
          label="Beside Each File"
          note="In the same folder as the file it worked on."
          onChoose={setOutputs}
        />
      </div>

      <div className="flex flex-col gap-1">
        <p className={partTitle}>
          Tools <span className="font-normal text-ink-faint">· {count} on</span>
        </p>
        <p className="text-xs text-ink-soft">
          Each reads files in its folders and saves new ones; none changes or
          deletes yours unless it says so.
          {never.length > 0 &&
            ` ${listWords(never)} are never offered to AI apps.`}
        </p>
        {choices.map((group) => (
          <div key={group.id} className="flex flex-col">
            <p className="pt-2 pb-1 text-[12px] text-ink-faint">{group.name}</p>
            {group.tools.map((tool) => (
              <div
                key={tool.id}
                className="flex items-center gap-4 border-t border-rule py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {tool.name}
                  </p>
                  <p className="text-xs text-ink-soft">{tool.line}</p>
                </div>
                <Switch
                  label={tool.name}
                  checked={tools.has(tool.id)}
                  onChange={(on) => toggle(tool.id, on)}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Sheet>
  );
}
