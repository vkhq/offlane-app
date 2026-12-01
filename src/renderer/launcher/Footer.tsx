import { actionTitle, SECONDARY_ACTION } from '../../shared/launcher/commands';
import { holdsFile } from '../../shared/launcher/escape';
import { heldToolOf } from '../../shared/launcher/held';
import type { ActionId, LauncherItem } from '../../shared/launcher/types';
import { toolLaunches } from './providers/tools';

/** What an action is called in the footer: a held row that runs says its
 *  tool's word ("Compress ↵  Adjust ⌘↵"), one that opens says so. */
function footerTitle(action: ActionId, item: LauncherItem): string {
  if (item.source === 'held' && action === 'do' && item.does === 'run') {
    return toolLaunches.get(heldToolOf(item.id) ?? '')?.action ?? 'Run';
  }
  return actionTitle(action, item.source, item.id);
}

type FooterProps = {
  /** The selected row's item, if any. */
  item: LauncherItem | undefined;
  /** A note of what an action did. */
  toast: string | null;
  /** The app it was opened over: what is pasted goes there. */
  frontApp?: string | null;
  /** How many file rows are chosen together, to hold with ⇥. */
  ticked?: number;
  /** What is known of what is held: "1:42 · 248 MB", said when there is
   *  no note to say. */
  details?: string;
  /** For a tool picked first: what ↵ does with a file ("Compress"). */
  forTool?: string;
};

/** The bar over the end of a list: a note of what an action did, at the
 *  left; what ↵ and ⌘↵ do with the selected item, and the ⌘K panel, at the
 *  right. */
export function Footer({
  item,
  toast,
  frontApp,
  ticked = 0,
  details,
  forTool,
}: FooterProps) {
  const action = item?.actions[0];
  // What ⌘↵ does, when the row has it.
  const secondary = item && SECONDARY_ACTION[item.source];
  const second =
    item && secondary && item.actions.includes(secondary) ? secondary : null;
  if (!action && !toast && !details) return null;
  if (ticked > 1) {
    // Several chosen: ↵ and ⌘K are for one, so only ⇥ is offered.
    return (
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-2 pb-2">
        <span
          role="status"
          className="truncate pl-2.5 text-[12px] text-launcher-soft"
        >
          {toast ?? details}
        </span>
        <div className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-[12px] font-medium text-white">
          <span className="mr-1">{ticked} files</span>
          {forTool ? (
            <>
              <span className="mr-1 text-launcher-soft">· {forTool}</span>
              <Kbd>↵</Kbd>
            </>
          ) : (
            <>
              <span className="mr-1 text-launcher-soft">· Hold</span>
              <Kbd>⇥</Kbd>
            </>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-2 pb-2">
      <span
        role="status"
        className="truncate pl-2.5 text-[12px] text-launcher-soft"
      >
        {toast ?? details}
      </span>
      {item && action && forTool && holdsFile(item) ? (
        // A file for a tool picked first: ↵ does the tool, ⌘↵ adjusts.
        <div className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-[12px] font-medium text-white">
          <span className="mr-1 max-w-60 truncate">{forTool}</span>
          <Kbd>↵</Kbd>
          <span className="mr-1 ml-3 text-launcher-soft">Adjust</span>
          <Kbd>⌘</Kbd>
          <Kbd>↵</Kbd>
          <span className="mr-1 ml-3 text-launcher-soft">Actions</span>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </div>
      ) : (
        item &&
        action && (
          <div className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-[12px] font-medium text-white">
            <span className="mr-1 max-w-60 truncate">
              {action === 'paste-clip' && frontApp
                ? `Paste into ${frontApp}`
                : footerTitle(action, item)}
            </span>
            <Kbd>↵</Kbd>
            {second && (
              <>
                <span className="mr-1 ml-3 max-w-44 truncate text-launcher-soft">
                  {footerTitle(second, item)}
                </span>
                <Kbd>⌘</Kbd>
                <Kbd>↵</Kbd>
              </>
            )}
            {holdsFile(item) && !item.folder && (
              <>
                <span className="mr-1 ml-3 text-launcher-soft">Hold</span>
                <Kbd>⇥</Kbd>
              </>
            )}
            <span className="mr-1 ml-3 text-launcher-soft">Actions</span>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </div>
        )
      )}
    </div>
  );
}

/** A key, as the footer shows it. */
export function Kbd({ children }: { children: string }) {
  return (
    <kbd className="flex size-4.5 items-center justify-center rounded-[5px] border border-launcher-line font-sans text-[11px] text-launcher-soft">
      {children}
    </kbd>
  );
}
