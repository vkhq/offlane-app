import { useCoreAway } from '../coreState';

/**
 * A slim bar under the tabs while Offlane's core is away and the app is
 * reaching it again. The page under it stays as it was; only its runs are
 * held (see OptionsBar) until the core is back.
 */
export function CoreAwayBar() {
  const away = useCoreAway();
  if (!away) return null;
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-0 top-10 z-20 flex h-6 items-center justify-center bg-ink/85 text-[12px] font-medium text-canvas"
    >
      {away}
    </div>
  );
}
