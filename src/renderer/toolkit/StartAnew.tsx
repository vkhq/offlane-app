import { type Item, nameOf } from './DropZone';
import { smallButton } from './styles';

/**
 * Files given to a page that keeps what it has (it has run, or its editor
 * has a file open): they weren't added, and a button opens the tool again
 * in a new tab with them, so nothing here is replaced.
 */
export function StartAnew({
  files,
  onStart,
}: {
  files: Item[];
  onStart: () => void;
}) {
  const names = files.flatMap((file) => nameOf(file) ?? []);
  const what =
    files.length > 1
      ? `These ${files.length} weren’t`
      : names[0]
        ? `“${names[0]}” wasn’t`
        : 'That link wasn’t';
  return (
    <div role="status" className="flex flex-col items-start gap-2 px-1">
      <p className="text-xs text-ink-soft">
        {what} added, so what is here stays as it is.
      </p>
      <button type="button" onClick={onStart} className={smallButton}>
        {files.length > 1
          ? 'Start a New One with These'
          : names[0]
            ? 'Start a New One with This File'
            : 'Start a New One with This Link'}
      </button>
    </div>
  );
}
