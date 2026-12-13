// SPDX-License-Identifier: GPL-3.0-or-later
// One action from Shortcuts, from the files it was given to the files it
// gives back. Shortcuts hands an action its files as data, not paths, so
// each is handed to the core as bytes, in pieces; the core runs the recipe
// or tool on its own copies, and the results are read back the same way
// into a folder of the extension's own, which Shortcuts takes them from.
//
// The task is always ended, whatever happens: the core then removes its
// copies, and a run still going (the person stopped the shortcut) is
// cancelled. Nothing the person gave is changed: Offlane only ever had a
// copy.
import Foundation

/** A file an action was given: its name, its size, and its bytes in
 *  pieces, so a long video is never held whole. */
public protocol FileSource {
  var name: String { get }
  var size: Int { get }
  func read(at offset: Int, count: Int) throws -> Data
}

/** A file given as bytes. */
public struct BytesSource: FileSource {
  public let name: String
  public let bytes: Data

  public init(name: String, bytes: Data) {
    self.name = name
    self.bytes = bytes
  }

  public var size: Int { bytes.count }

  public func read(at offset: Int, count: Int) throws -> Data {
    let start = bytes.startIndex + min(offset, bytes.count)
    let end = bytes.startIndex + min(offset + count, bytes.count)
    return bytes.subdata(in: start..<end)
  }
}

/** A file given by where it is, read a piece at a time. */
public final class FileAtSource: FileSource {
  public let name: String
  public let size: Int
  private let handle: FileHandle

  public init(name: String, url: URL) throws {
    self.name = name
    handle = try FileHandle(forReadingFrom: url)
    size = Int(try handle.seekToEnd())
  }

  deinit {
    try? handle.close()
  }

  public func read(at offset: Int, count: Int) throws -> Data {
    try handle.seek(toOffset: UInt64(offset))
    return try handle.read(upToCount: count) ?? Data()
  }
}

/** What an action runs. */
public enum ActionKind: Equatable {
  case recipe(id: String)
  case tool(id: String, values: JSON)
  case text
}

/** What an action gives back. */
public struct ActionResult: Equatable {
  /** The files made, in order, where the extension keeps them. */
  public let files: [URL]
  /** Get Text from File: all the text read. */
  public let text: String?
}

/** The core's limits for an action, which it checks too: said before
 *  anything is handed over, so a shortcut fails at once. */
public let maxActionFiles = 100
public let maxActionFileBytes = 16 * 1024 * 1024 * 1024
/** The most bytes in one piece handed over, and in one read back. */
public let writePieceBytes = 512 * 1024
public let readPieceBytes = 8 * 1024 * 1024
/** The longest name a file is handed over with. */
let maxGivenName = 1024

/** Checks the files given, before anything is handed over. */
public func checkGiven(_ files: [FileSource]) throws {
  if files.isEmpty { throw ShortcutsError.said("Give the action at least one file.") }
  if files.count > maxActionFiles {
    throw ShortcutsError.said("An action takes \(maxActionFiles) files at most.")
  }
  for file in files where file.size > maxActionFileBytes {
    throw ShortcutsError.said("\(shownName(file.name)) is too large: an action takes files up to 16 GB.")
  }
}

/** A name to hand over: its own, cut short, or "File". The core makes it
 *  safe again; this only keeps it within what a call may carry. */
public func givenName(_ name: String) -> String {
  let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
  if trimmed.isEmpty { return "File" }
  if trimmed.utf16.count <= maxGivenName { return trimmed }
  var cut = ""
  for character in trimmed {
    if cut.utf16.count + String(character).utf16.count > maxGivenName { break }
    cut.append(character)
  }
  return cut
}

/** A name as said to the person, short enough to read. */
func shownName(_ name: String) -> String {
  let given = givenName(name)
  return given.count > 60 ? String(given.prefix(59)) + "…" : given
}

/**
 * What a result is called in the extension's folder: the core's name for
 * it, with nothing that could reach outside the folder. Slashes, colons
 * and control characters become dashes, and leading dots go.
 */
public func resultName(_ name: String) -> String {
  let mapped = String(
    String.UnicodeScalarView(
      name.unicodeScalars.map { scalar in
        scalar == "/" || scalar == ":" || scalar == "\\" || scalar.value < 0x20
          || scalar.value == 0x7f ? "-" : scalar
      }))
  var safe = Substring(mapped.trimmingCharacters(in: .whitespaces))
  while let first = safe.first, first == "." || first == " " { safe = safe.dropFirst() }
  let cut = String(safe.prefix(200))
  return cut.isEmpty ? "Result" : cut
}

/** How a run stands, as the core answers a wait. */
public struct RunState: Equatable {
  public enum Phase: String {
    case waiting, running, done, failed, cancelled
  }
  public let phase: Phase
  public let progress: Int
  public let results: [(name: String, size: Int)]
  public let failed: [(file: String, error: String)]
  public let text: String?
  public let cut: Bool

  public static func == (a: RunState, b: RunState) -> Bool {
    a.phase == b.phase && a.progress == b.progress && a.text == b.text && a.cut == b.cut
      && a.results.map(\.name) == b.results.map(\.name)
      && a.results.map(\.size) == b.results.map(\.size)
      && a.failed.map(\.file) == b.failed.map(\.file)
      && a.failed.map(\.error) == b.failed.map(\.error)
  }

  public var ended: Bool { phase == .done || phase == .failed || phase == .cancelled }
}

/** Reads a wait's answer. Anything not of its shape breaks the action. */
public func readRunState(_ value: JSON) throws -> RunState {
  guard let phaseText = value["state"]?.string, let phase = RunState.Phase(rawValue: phaseText),
    let progress = value["progress"]?.int
  else { throw ShortcutsError.lost }
  var results = [(name: String, size: Int)]()
  for entry in value["results"]?.array ?? [] {
    guard let name = entry["name"]?.string, let size = entry["size"]?.int, size >= 0 else {
      throw ShortcutsError.lost
    }
    results.append((name, size))
  }
  var failed = [(file: String, error: String)]()
  for entry in value["failed"]?.array ?? [] {
    guard let file = entry["file"]?.string, let error = entry["error"]?.string else {
      throw ShortcutsError.lost
    }
    failed.append((file, error))
  }
  return RunState(
    phase: phase, progress: max(0, min(100, progress)), results: results, failed: failed,
    text: value["text"]?.string, cut: value["cut"]?.bool ?? false)
}

/**
 * What an ended run means for the shortcut. Stopped is stopped; a run that
 * made something gives that back, even if some files failed, as Shortcuts
 * has nowhere to show a warning; one that made nothing says why, in the
 * core's words for the first file that failed.
 */
public func checkEnded(_ state: RunState) throws {
  switch state.phase {
  case .cancelled:
    throw ShortcutsError.stopped
  case .done, .failed:
    if !state.results.isEmpty { return }
    if let first = state.failed.first {
      throw ShortcutsError.core("\(lastPart(first.file)): \(first.error)")
    }
    if state.phase == .failed { throw ShortcutsError.said("Offlane couldn’t finish the run.") }
  case .waiting, .running:
    throw ShortcutsError.lost
  }
}

/** The name at the end of what the core calls a failed file. */
func lastPart(_ file: String) -> String {
  let name = (file as NSString).lastPathComponent
  return name.isEmpty ? "A file" : shownName(name)
}

/** The texts read, one after another with a blank line between, as the
 *  core joins them. */
public func joinTexts(_ texts: [String]) -> String {
  texts.map { text in
    var trimmed = Substring(text)
    while let last = trimmed.last, last.isWhitespace { trimmed = trimmed.dropLast() }
    return String(trimmed)
  }.joined(separator: "\n\n")
}

/** Whether the person has stopped the shortcut. */
public typealias Stopped = () -> Bool

public final class Action {
  private let core: CoreCalls
  private let folder: URL
  private let progress: (Double) -> Void
  private let stopped: Stopped

  /**
   * `folder` is where results are written: the extension's own, made
   * afresh for this action. `progress` is told how far the whole action
   * has come, from 0 to 1.
   */
  public init(
    core: CoreCalls, folder: URL, progress: @escaping (Double) -> Void = { _ in },
    stopped: @escaping Stopped = { false }
  ) {
    self.core = core
    self.folder = folder
    self.progress = progress
    self.stopped = stopped
  }

  public func run(_ kind: ActionKind, files: [FileSource]) throws -> ActionResult {
    try checkGiven(files)
    let begun = try core.call("shortcuts.begin", .object([:]))
    guard let task = begun["task"]?.string, isTaskId(task) else { throw ShortcutsError.lost }
    do {
      let result = try runTask(task, kind, files)
      end(task)
      return result
    } catch {
      end(task)
      throw error
    }
  }

  /** Ends the task. Best effort: a core that has gone clears it itself. */
  private func end(_ task: String) {
    _ = try? core.call("shortcuts.end", .object(["task": .string(task)]))
  }

  private func check() throws {
    if stopped() { throw ShortcutsError.stopped }
  }

  private func runTask(_ task: String, _ kind: ActionKind, _ files: [FileSource]) throws
    -> ActionResult
  {
    let total = max(1, files.reduce(0) { $0 + $1.size })
    var sent = 0
    for file in files {
      try check()
      let given = try core.call(
        "shortcuts.give",
        .object([
          "task": .string(task), "name": .string(givenName(file.name)), "size": .int(file.size),
        ]))
      guard let place = given["file"]?.int else { throw ShortcutsError.lost }
      var offset = 0
      while offset < file.size {
        try check()
        let piece = try file.read(at: offset, count: min(writePieceBytes, file.size - offset))
        if piece.isEmpty {
          throw ShortcutsError.said("\(shownName(file.name)) changed while it was being handed over.")
        }
        _ = try core.call(
          "shortcuts.write",
          .object([
            "task": .string(task), "file": .int(place), "offset": .int(offset),
            "data": .string(piece.base64EncodedString()),
          ]))
        offset += piece.count
        sent += piece.count
        // Handing over is the first fifth of the action; the run the rest.
        progress(0.2 * Double(sent) / Double(total))
      }
    }
    try check()
    let taskField: [String: JSON] = ["task": .string(task)]
    switch kind {
    case .recipe(let id):
      _ = try core.call(
        "shortcuts.runRecipe", .object(taskField.merging(["recipe": .string(id)]) { $1 }))
    case .tool(let id, let values):
      _ = try core.call(
        "shortcuts.runTool",
        .object(taskField.merging(["tool": .string(id), "values": values]) { $1 }))
    case .text:
      _ = try core.call("shortcuts.getText", .object(taskField))
    }
    var state: RunState
    repeat {
      try check()
      state = try readRunState(try core.call("shortcuts.wait", .object(taskField)))
      // A run that was started is never waiting again; asking on would
      // only spin.
      if state.phase == .waiting { throw ShortcutsError.lost }
      progress(0.2 + 0.7 * Double(state.progress) / 100)
    } while !state.ended
    try checkEnded(state)
    let made = try fetch(task, state.results)
    progress(1)
    guard kind == .text else { return ActionResult(files: made, text: nil) }
    if !state.cut, let text = state.text { return ActionResult(files: made, text: text) }
    // The answer held only part of it: all of it is in the text files.
    let texts = try made.filter { $0.pathExtension.lowercased() == "txt" }.map {
      String(decoding: try Data(contentsOf: $0), as: UTF8.self)
    }
    return ActionResult(files: made, text: joinTexts(texts))
  }

  /** Reads each result back into the action's folder, each in a folder of
   *  its own so two of one name keep it. */
  private func fetch(_ task: String, _ results: [(name: String, size: Int)]) throws -> [URL] {
    let manager = FileManager.default
    var made = [URL]()
    for (at, result) in results.enumerated() {
      try check()
      let place = folder.appendingPathComponent(String(at), isDirectory: true)
      try manager.createDirectory(at: place, withIntermediateDirectories: true)
      let file = place.appendingPathComponent(resultName(result.name))
      guard manager.createFile(atPath: file.path, contents: nil) else {
        throw ShortcutsError.said("Offlane’s actions couldn’t keep what was made.")
      }
      let handle = try FileHandle(forWritingTo: file)
      defer { try? handle.close() }
      var start = 0
      var size = result.size
      repeat {
        try check()
        let (answer, bytes) = try core.callForBytes(
          "shortcuts.read",
          .object([
            "task": .string(task), "result": .int(at), "start": .int(start),
            "length": .int(readPieceBytes),
          ]))
        guard let whole = answer["size"]?.int, whole >= 0, bytes.count <= readPieceBytes else {
          throw ShortcutsError.lost
        }
        size = whole
        if bytes.isEmpty && start < size { throw ShortcutsError.lost }
        try handle.write(contentsOf: bytes)
        start += bytes.count
      } while start < size
      made.append(file)
    }
    return made
  }
}

/** A task's or a recipe's id: 32 lowercase hex digits, made by the core. */
public func isTaskId(_ value: String) -> Bool {
  value.utf8.count == 32 && value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
}
