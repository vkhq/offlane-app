// SPDX-License-Identifier: GPL-3.0-or-later
// What the extension tells the person when an action can't be done. The
// words are shown by Shortcuts as they are, so they say what to do next
// and never hold a path, a key or a secret.
import Foundation

public enum ShortcutsError: Error, Equatable {
  /** Nothing answers at the core's socket. */
  case notRunning
  /** The core's folder is too deep to reach, or isn't the person's own. */
  case unreachable
  /** The extension has no secret yet: the app hasn't run since it came. */
  case notSetUp
  /** The core didn't let the extension in. */
  case refused
  /** The connection broke, or the core said something it never says. */
  case lost
  /** The person stopped the shortcut. */
  case stopped
  /** What the core answered, in its own words. */
  case core(String)
  /** A check of the extension's own, in words. */
  case said(String)
}

extension ShortcutsError: LocalizedError {
  public var errorDescription: String? {
    switch self {
    case .notRunning:
      return "Offlane isn’t running. Open Offlane, then run the shortcut again."
    case .unreachable:
      return "Offlane’s actions can’t reach Offlane on this Mac."
    case .notSetUp:
      return "Offlane’s actions aren’t set up yet. Open Offlane once, then run the shortcut again."
    case .refused:
      return "Offlane didn’t let its actions in. Update Offlane, open it, then run the shortcut again."
    case .lost:
      return "The connection to Offlane was lost. Run the shortcut again."
    case .stopped:
      return "The shortcut was stopped."
    case .core(let words), .said(let words):
      return words
    }
  }
}

/** How an error from the core reaches the person: its own words, except
 *  for a refusal to let the extension in, which is said plainly. */
public func shortcutsError(_ error: CoreError) -> ShortcutsError {
  if error.code == CoreError.unauthenticated || error.code == CoreError.forbidden {
    return .refused
  }
  return .core(error.message)
}
