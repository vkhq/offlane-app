// SPDX-License-Identifier: GPL-3.0-or-later
// What the actions share: reaching the core with the extension's secret,
// turning the files Shortcuts gives into pieces to hand over, and the
// results back into files for Shortcuts. The work is blocking, one call at
// a time, so it runs on a thread of its own, and stopping the shortcut is
// passed to it as a flag it checks between calls.
import AppIntents
import CryptoKit
import Foundation
import Security
import UniformTypeIdentifiers

/** The Keychain item the core keeps the extension's secret in. Part of
 *  the contract with the core, so these never change. */
private let secretService = "app.offlane.shortcuts-secret"
private let secretAccount = "shortcuts"

/** The extension's secret: 32 bytes the core put in the login keychain,
 *  in an item whose access list names this extension by its signature. */
func shortcutsSecret() throws -> [UInt8] {
  let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: secretService,
    kSecAttrAccount as String: secretAccount,
    kSecReturnData as String: true,
    kSecMatchLimit as String: kSecMatchLimitOne,
  ]
  var found: CFTypeRef?
  let status = SecItemCopyMatching(query as CFDictionary, &found)
  guard status == errSecSuccess, let data = found as? Data, data.count == secretBytes else {
    // Not there (the app hasn't run since the extension came), or not
    // ours to read: both are put right by opening Offlane.
    throw ShortcutsError.notSetUp
  }
  return [UInt8](data)
}

/** HMAC-SHA256, for the answer to the core's challenge. */
func hmacSHA256(_ key: [UInt8], _ message: [UInt8]) -> [UInt8] {
  let code = HMAC<SHA256>.authenticationCode(for: message, using: SymmetricKey(data: key))
  return [UInt8](code)
}

/** The app's version, which the extension's own is built with. */
private var appVersion: String {
  Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0"
}

/** A connection to the core, let in as the extension. */
func connectToCore() throws -> CoreConnection {
  try openCore(
    home: realHome(), secret: shortcutsSecret, version: appVersion, sign: hmacSHA256)
}

/** A flag set when the shortcut is stopped, read from the working thread. */
final class StopFlag: @unchecked Sendable {
  private let lock = NSLock()
  private var stopped = false

  func stop() {
    lock.lock()
    stopped = true
    lock.unlock()
  }

  var isStopped: Bool {
    lock.lock()
    defer { lock.unlock() }
    return stopped
  }
}

/** Runs blocking work on a thread of its own, stopping it with the task. */
func offThread<T>(_ work: @escaping (StopFlag) throws -> T) async throws -> T {
  let flag = StopFlag()
  return try await withTaskCancellationHandler {
    try await withCheckedThrowingContinuation { continuation in
      Thread {
        do {
          continuation.resume(returning: try work(flag))
        } catch {
          continuation.resume(throwing: error)
        }
      }.start()
    }
  } onCancel: {
    flag.stop()
  }
}

/** A file from Shortcuts, read where it is when Shortcuts says, and
 *  otherwise from the bytes it hands over. */
func source(of file: IntentFile) throws -> FileSource {
  let name = file.filename
  if let url = file.fileURL {
    let reached = url.startAccessingSecurityScopedResource()
    defer { if reached { url.stopAccessingSecurityScopedResource() } }
    if let found = try? FileAtSource(name: name, url: url) { return found }
  }
  return BytesSource(name: name, bytes: file.data)
}

/** Where this action's results are kept for Shortcuts to take. */
func resultsFolder() throws -> URL {
  try newResultsFolder(
    base: FileManager.default.temporaryDirectory.appendingPathComponent(
      resultsFolderName, isDirectory: true))
}

/** The results, as files Shortcuts takes. */
func intentFiles(_ urls: [URL]) -> [IntentFile] {
  urls.map { url in
    IntentFile(
      fileURL: url, filename: url.lastPathComponent,
      type: UTType(filenameExtension: url.pathExtension))
  }
}

/** The progress Shortcuts shows for an action. Before macOS 14 an action
 *  has none to set, so what is set goes nowhere. */
func shownProgress(of action: some AppIntent) -> Progress {
  if #available(macOS 14.0, *), let reporting = action as? any ProgressReportingIntent {
    return reporting.progress
  }
  return Progress(totalUnitCount: 100)
}

/** Runs an action: the files handed over, the run followed, the results
 *  read back. `progress` is the intent's, from 0 to 100. */
func runAction(_ kind: ActionKind, files: [IntentFile], progress: Progress) async throws
  -> ActionResult
{
  let sources = try files.map(source(of:))
  progress.totalUnitCount = 100
  return try await offThread { flag in
    let core = try connectToCore()
    defer { core.close() }
    let action = Action(
      core: core, folder: try resultsFolder(),
      progress: { progress.completedUnitCount = Int64($0 * 100) },
      stopped: { flag.isStopped })
    return try action.run(kind, files: sources)
  }
}

/** One call to the core, for the lists actions offer. */
func askCore<T>(_ read: @escaping (CoreConnection) throws -> T) async throws -> T {
  try await offThread { _ in
    let core = try connectToCore()
    defer { core.close() }
    return try read(core)
  }
}
