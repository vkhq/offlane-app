// SPDX-License-Identifier: GPL-3.0-or-later
// What Preferences says under Download Folder: the folder in use, as words,
// and under it why a folder just chosen wasn't taken. The core refuses a
// folder that isn't the person's own; the row then keeps the old folder,
// and with no word of why it looked as if Change… had done nothing.

/** The lines of the Download Folder row's note. The refusal has a role of
 *  its own, so VoiceOver says it as it comes; the folder's words are read
 *  with the row as before. */
export function SaveFolderNote({
  words,
  refused,
}: {
  /** The save folder in use, as words. */
  words: string;
  /** Why the folder chosen last wasn't taken; empty when it was, or when
   *  none was chosen. */
  refused: string;
}) {
  return (
    <>
      <span className="block">{words}</span>
      {refused !== '' && (
        <span role="alert" className="block text-brand-text">
          {refused}
        </span>
      )}
    </>
  );
}
