// SPDX-License-Identifier: GPL-3.0-or-later
// Where the core's socket is, worked out as the core works it out:
// `<data folder>/run/core.sock`, the data folder being Offlane's in the
// person's Application Support. The extension is sandboxed, so its own
// home is a container: the person's real home folder is asked of the
// system instead. The sandbox lets it reach that one socket and nothing
// else (see the extension's entitlements).
//
// When the person's user name is so long the path doesn't fit a socket's
// 103 bytes, the core uses a folder in their temporary folder, which the
// sandbox keeps from the extension, so it says it can't reach Offlane.
import Foundation

#if canImport(Darwin)
  import Darwin
#else
  import Glibc
#endif

/** The folder Offlane keeps its data in, as the app names it. */
public let dataFolderName = "Offlane"

/** The longest socket path, in bytes, not counting the terminating zero. */
public let maxSocketPathBytes = 103

/** The socket's path for this home folder, or nil when it doesn't fit. */
public func coreSocketPath(home: String) -> String? {
  let trimmed = home.hasSuffix("/") ? String(home.dropLast()) : home
  guard trimmed.hasPrefix("/") else { return nil }
  let path = "\(trimmed)/Library/Application Support/\(dataFolderName)/run/core.sock"
  return path.utf8.count <= maxSocketPathBytes ? path : nil
}

/** The person's own home folder, not the sandbox's container. */
public func realHome() -> String? {
  guard let entry = getpwuid(getuid()), let dir = entry.pointee.pw_dir else { return nil }
  let home = String(cString: dir)
  return home.isEmpty ? nil : home
}

/** What `lstat` says of the socket's folder, as far as judging it goes. */
public struct FolderLook: Equatable {
  public let isLink: Bool
  public let isFolder: Bool
  public let owner: UInt32
  public let mode: UInt32

  public init(isLink: Bool, isFolder: Bool, owner: UInt32, mode: UInt32) {
    self.isLink = isLink
    self.isFolder = isFolder
    self.owner = owner
    self.mode = mode
  }
}

/**
 * Whether the socket's folder may be trusted, as the app judges it: a
 * folder, not a link, the person's own, open to no one else. A folder the
 * sandbox won't let the extension look at (nil) is let through: only the
 * person's own programs can put a socket there, and one that did would
 * learn an answer to a single challenge, never the secret.
 */
public func folderMayBeUsed(_ look: FolderLook?, uid: UInt32) -> Bool {
  guard let look else { return true }
  return !look.isLink && look.isFolder && look.owner == uid && look.mode & 0o7777 == 0o700
}

/** Looks at a folder without following a link; nil when it can't. */
public func lookAt(_ folder: String) -> FolderLook? {
  var info = stat()
  guard lstat(folder, &info) == 0 else { return nil }
  let type = UInt32(info.st_mode) & UInt32(S_IFMT)
  return FolderLook(
    isLink: type == UInt32(S_IFLNK),
    isFolder: type == UInt32(S_IFDIR),
    owner: UInt32(info.st_uid),
    mode: UInt32(info.st_mode)
  )
}
