// SPDX-License-Identifier: GPL-3.0-or-later
// The folders the extension gives results back from. Shortcuts reads a
// result after the action has ended, so its folder can't go then; each
// action instead clears the folders older actions left, once Shortcuts
// has long had time to take what was in them.
import Foundation

/** How long an action's results are kept for Shortcuts to take. */
public let keepResultsSeconds: TimeInterval = 60 * 60

/** The name of the extension's folder of results, in its own temporary
 *  folder (inside its container). */
public let resultsFolderName = "Offlane Results"

/** The folders in `base` that are old enough to clear: made by an action,
 *  by their name, and last changed before the time results are kept. */
public func staleFolders(_ entries: [(name: String, changed: Date)], now: Date) -> [String] {
  entries.filter { entry in
    isActionFolderName(entry.name) && now.timeIntervalSince(entry.changed) >= keepResultsSeconds
  }.map(\.name)
}

/** An action's folder is named by a fresh UUID, so nothing else in the
 *  base folder is ever taken for one. */
func isActionFolderName(_ name: String) -> Bool {
  UUID(uuidString: name) != nil
}

/**
 * A new folder for one action's results, in `base`, after clearing old
 * ones. A folder that can't be cleared is left for the next action.
 */
public func newResultsFolder(
  base: URL, now: Date = Date(), id: UUID = UUID(), manager: FileManager = .default
) throws -> URL {
  try manager.createDirectory(at: base, withIntermediateDirectories: true)
  let names = (try? manager.contentsOfDirectory(atPath: base.path)) ?? []
  let entries: [(name: String, changed: Date)] = names.compactMap { name in
    let at = base.appendingPathComponent(name)
    guard let info = try? manager.attributesOfItem(atPath: at.path),
      info[.type] as? FileAttributeType == .typeDirectory,
      let changed = info[.modificationDate] as? Date
    else { return nil }
    return (name, changed)
  }
  for name in staleFolders(entries, now: now) {
    try? manager.removeItem(at: base.appendingPathComponent(name))
  }
  let folder = base.appendingPathComponent(id.uuidString, isDirectory: true)
  try manager.createDirectory(at: folder, withIntermediateDirectories: false)
  return folder
}
