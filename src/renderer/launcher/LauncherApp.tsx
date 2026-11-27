import { Search } from '../components/icons';

/**
 * The launcher panel's page: for now only its search row, styled as Quick
 * Search's in the main window so the two read as one app.
 */
export function LauncherApp() {
  return (
    <label className="flex h-14 shrink-0 items-center gap-3 pr-5 pl-5.5">
      <Search size={19} className="shrink-0 text-ink-soft" />
      <input
        autoFocus
        aria-label="Search Offlane"
        placeholder="Search"
        className="min-w-0 flex-1 bg-transparent text-[17px] caret-accent outline-none select-text placeholder:text-ink-faint"
      />
    </label>
  );
}
