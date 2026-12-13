// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest

@testable import ShortcutsKit

final class PlaceTests: XCTestCase {
  func testTheSocketIsInThePersonsDataFolder() {
    XCTAssertEqual(
      coreSocketPath(home: "/Users/sam"),
      "/Users/sam/Library/Application Support/Offlane/run/core.sock")
    XCTAssertEqual(
      coreSocketPath(home: "/Users/sam/"),
      "/Users/sam/Library/Application Support/Offlane/run/core.sock")
  }

  func testAPathTooLongForASocketIsNone() {
    // 46 bytes of user name fit, as the core says; 47 don't.
    XCTAssertNotNil(coreSocketPath(home: "/Users/" + String(repeating: "n", count: 46)))
    XCTAssertNil(coreSocketPath(home: "/Users/" + String(repeating: "n", count: 47)))
    XCTAssertNil(coreSocketPath(home: "relative"))
  }

  func testOnlyThePersonsOwnClosedFolderIsUsed() {
    let good = FolderLook(isLink: false, isFolder: true, owner: 501, mode: 0o40700)
    XCTAssertTrue(folderMayBeUsed(good, uid: 501))
    XCTAssertFalse(folderMayBeUsed(good, uid: 502))
    XCTAssertFalse(
      folderMayBeUsed(FolderLook(isLink: true, isFolder: false, owner: 501, mode: 0o120700), uid: 501))
    XCTAssertFalse(
      folderMayBeUsed(FolderLook(isLink: false, isFolder: false, owner: 501, mode: 0o100700), uid: 501))
    XCTAssertFalse(
      folderMayBeUsed(FolderLook(isLink: false, isFolder: true, owner: 501, mode: 0o40750), uid: 501))
    XCTAssertFalse(
      folderMayBeUsed(FolderLook(isLink: false, isFolder: true, owner: 501, mode: 0o41700), uid: 501))
    // Hidden by the sandbox: the core's own checks stand.
    XCTAssertTrue(folderMayBeUsed(nil, uid: 501))
  }

  func testARealFolderIsLookedAtWithoutFollowingLinks() throws {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let folder = base.appendingPathComponent("run")
    try FileManager.default.createDirectory(
      at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    defer { try? FileManager.default.removeItem(at: base) }
    let link = base.appendingPathComponent("link")
    try FileManager.default.createSymbolicLink(at: link, withDestinationURL: folder)
    XCTAssertTrue(folderMayBeUsed(lookAt(folder.path), uid: UInt32(getuid())))
    XCTAssertEqual(lookAt(link.path)?.isLink, true)
    XCTAssertFalse(folderMayBeUsed(lookAt(link.path), uid: UInt32(getuid())))
    XCTAssertNil(lookAt(base.appendingPathComponent("missing").path))
  }

  func testTheHomeFolderIsTheSystems() {
    XCTAssertNotNil(realHome())
  }
}

final class FolderTests: XCTestCase {
  func testOnlyActionFoldersOldEnoughAreCleared() {
    let now = Date(timeIntervalSince1970: 100_000)
    let old = now.addingTimeInterval(-keepResultsSeconds)
    let fresh = now.addingTimeInterval(-60)
    let id = UUID().uuidString
    let other = UUID().uuidString
    XCTAssertEqual(
      staleFolders([(id, old), (other, fresh), ("notes", old)], now: now), [id])
  }

  func testANewFolderIsMadeAndOldOnesGo() throws {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: base) }
    let first = try newResultsFolder(base: base)
    try Data("x".utf8).write(to: first.appendingPathComponent("made.png"))
    let kept = base.appendingPathComponent("kept")
    try FileManager.default.createDirectory(at: kept, withIntermediateDirectories: true)
    let later = Date().addingTimeInterval(keepResultsSeconds + 60)
    let second = try newResultsFolder(base: base, now: later)
    XCTAssertFalse(FileManager.default.fileExists(atPath: first.path))
    XCTAssertTrue(FileManager.default.fileExists(atPath: second.path))
    XCTAssertTrue(FileManager.default.fileExists(atPath: kept.path), "not an action's folder")
  }
}
