// SPDX-License-Identifier: GPL-3.0-or-later
// A core for the action's tests: keeps what it is handed, checks pieces
// come in order as the core does, and answers waits from a script.
import Foundation

@testable import ShortcutsKit

final class FakeCore: CoreCalls {
  struct Given {
    var name: String
    var size: Int
    var bytes = Data()
  }

  let task = String(repeating: "a1", count: 16)
  var calls = [String]()
  var given = [Given]()
  var started: (method: String, params: JSON)?
  var ended = false
  /** What each wait answers, in turn; the last is repeated. */
  var waits: [JSON] = [.object(["state": .string("done"), "progress": .int(100)])]
  /** The results' bytes, by place. */
  var results = [Data]()
  /** A method that answers with this error. */
  var failing: (method: String, error: ShortcutsError)?
  /** Called on each wait, so a test can stop the shortcut half-way. */
  var onWait: () -> Void = {}
  var readLength = readPieceBytes

  func call(_ method: String, _ params: JSON) throws -> JSON {
    calls.append(method)
    if let failing, failing.method == method { throw failing.error }
    if method != "shortcuts.begin" && params["task"] != .string(task) {
      throw ShortcutsError.core("That Shortcuts action has ended")
    }
    switch method {
    case "shortcuts.begin":
      return .object(["task": .string(task)])
    case "shortcuts.give":
      guard let name = params["name"]?.string, let size = params["size"]?.int else {
        throw ShortcutsError.core("Invalid request")
      }
      given.append(Given(name: name, size: size))
      return .object(["file": .int(given.count - 1)])
    case "shortcuts.write":
      guard let place = params["file"]?.int, let offset = params["offset"]?.int,
        let text = params["data"]?.string, let bytes = Data(base64Encoded: text),
        given.indices.contains(place)
      else { throw ShortcutsError.core("Invalid request") }
      guard offset == given[place].bytes.count else {
        throw ShortcutsError.core("That piece isn’t the next one")
      }
      guard bytes.count <= writePieceBytes,
        offset + bytes.count <= given[place].size
      else { throw ShortcutsError.core("Invalid request") }
      given[place].bytes.append(bytes)
      return .object([:])
    case "shortcuts.runRecipe", "shortcuts.runTool", "shortcuts.getText":
      guard given.allSatisfy({ $0.bytes.count == $0.size }) else {
        throw ShortcutsError.core("A file wasn’t handed over whole")
      }
      started = (method, params)
      return .object([:])
    case "shortcuts.wait":
      onWait()
      return waits.count > 1 ? waits.removeFirst() : waits[0]
    case "shortcuts.end":
      ended = true
      return .object([:])
    default:
      throw ShortcutsError.core("No such method")
    }
  }

  func callForBytes(_ method: String, _ params: JSON) throws -> (JSON, Data) {
    calls.append(method)
    guard method == "shortcuts.read", let at = params["result"]?.int,
      let start = params["start"]?.int, results.indices.contains(at)
    else { throw ShortcutsError.core("Invalid request") }
    let whole = results[at]
    let end = min(whole.count, start + min(readLength, params["length"]?.int ?? 0))
    let piece = start < end ? whole.subdata(in: start..<end) : Data()
    return (
      .object([
        "binary": .bool(true), "size": .int(whole.count), "start": .int(start),
        "length": .int(piece.count),
      ]), piece
    )
  }
}

func doneWith(_ results: [(String, Int)], text: String? = nil, cut: Bool = false) -> JSON {
  var fields: [String: JSON] = [
    "state": .string("done"), "progress": .int(100),
    "results": .array(
      results.map { .object(["name": .string($0.0), "size": .int($0.1)]) }),
    "failed": .array([]),
  ]
  if let text {
    fields["text"] = .string(text)
    fields["cut"] = .bool(cut)
  }
  return .object(fields)
}
