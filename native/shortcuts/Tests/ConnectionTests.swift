// SPDX-License-Identifier: GPL-3.0-or-later
// The connection over a real Unix socket, against a small server that
// speaks the core's wire: its challenge, `hello`, calls, events between
// answers, binary answers, and what it does when something is wrong.
import Foundation
import XCTest

@testable import ShortcutsKit

#if canImport(Darwin)
  import Darwin
#else
  import Glibc
#endif

/** What the server read, kept for the test to look at once it is done. */
final class Received {
  private let lock = NSLock()
  private var values = [JSON]()

  func add(_ value: JSON) {
    lock.lock()
    values.append(value)
    lock.unlock()
  }

  var all: [JSON] {
    lock.lock()
    defer { lock.unlock() }
    return values
  }
}

/** A server on a socket of its own, answering one connection with a
 *  script: it reads messages and writes frames back. */
final class ScriptedServer {
  let path: String
  private let fd: Int32
  private let log = Received()
  private let done = DispatchSemaphore(value: 0)

  var received: [JSON] { log.all }

  init(folder: String, script: @escaping (_ read: () -> JSON?, _ send: (Data) -> Void) -> Void) {
    path = folder + "/core.sock"
    #if canImport(Darwin)
      fd = socket(AF_UNIX, SOCK_STREAM, 0)
    #else
      fd = socket(AF_UNIX, Int32(SOCK_STREAM.rawValue), 0)
    #endif
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    withUnsafeMutableBytes(of: &address.sun_path) { buffer in
      buffer.copyBytes(from: bytes)
      buffer[bytes.count] = 0
    }
    _ = withUnsafePointer(to: &address) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
      }
    }
    listen(fd, 1)
    let listener = fd
    let log = log
    let done = done
    Thread {
      let client = accept(listener, nil, nil)
      var reader = FrameReader()
      var frames = [Frame]()
      let read: () -> JSON? = {
        while frames.isEmpty {
          var buffer = [UInt8](repeating: 0, count: 65536)
          let count = recv(client, &buffer, buffer.count, 0)
          if count <= 0 { return nil }
          frames = (try? reader.push(Data(buffer[0..<count]))) ?? []
        }
        let value = try? JSON.decode(frames.removeFirst().body)
        if let value { log.add(value) }
        return value
      }
      let write: (Data) -> Void = { data in
        _ = data.withUnsafeBytes { buffer in
          #if canImport(Darwin)
            Darwin.send(client, buffer.baseAddress, data.count, 0)
          #else
            Glibc.send(client, buffer.baseAddress, data.count, 0)
          #endif
        }
      }
      script(read, write)
      close(client)
      done.signal()
    }.start()
  }

  func finish() {
    _ = done.wait(timeout: .now() + 5)
    close(fd)
  }
}

func json(_ text: String) -> Data {
  try! frameBytes(.json, Data(text.utf8))
}

func challengeFrame() -> Data {
  json(#"{"jsonrpc":"2.0","method":"challenge","params":{"nonce":"\#(nonceHex)","connection":"c-9"}}"#)
}

let welcome =
  #"{"connection":"c-9","core":"1.35.0","principal":{"kind":"shortcuts","name":"Offlane for Shortcuts"},"protocol":1,"scopes":["shortcuts","catalog.read"]}"#

final class ConnectionTests: XCTestCase {
  var folder: String!

  override func setUpWithError() throws {
    // Short, so the socket's path fits.
    folder = "/tmp/osk-\(UUID().uuidString.prefix(8))"
    try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
  }

  override func tearDownWithError() throws {
    try? FileManager.default.removeItem(atPath: folder)
  }

  func connect(_ server: ScriptedServer) throws -> CoreConnection {
    let connection = CoreConnection(stream: try UnixSocket.connect(path: server.path, timeoutSeconds: 5))
    try connection.admit(
      secret: [UInt8](repeating: 9, count: 32), version: "1.2.3", sign: RecordingSigner().sign)
    return connection
  }

  func testItIsLetInThenCallsAndReadsBytesPastEvents() throws {
    let server = ScriptedServer(folder: folder) { read, send in
      send(challengeFrame())
      guard let hello = read() else { return }
      send(json(#"{"jsonrpc":"2.0","id":\#(hello["id"]!.int!),"result":\#(welcome)}"#))
      guard let begin = read() else { return }
      // An event between the call and its answer is let go.
      send(json(#"{"jsonrpc":"2.0","method":"event","params":{"topic":"x"}}"#))
      send(json(#"{"jsonrpc":"2.0","id":\#(begin["id"]!.int!),"result":{"task":"t"}}"#))
      guard let readCall = read() else { return }
      send(
        json(
          #"{"jsonrpc":"2.0","id":\#(readCall["id"]!.int!),"result":{"binary":true,"size":3,"start":0,"length":3}}"#
        ))
      send(try! frameBytes(.binary, Data([7, 8, 9])))
    }
    let connection = try connect(server)
    XCTAssertEqual(try connection.call("shortcuts.begin", .object([:]))["task"], .string("t"))
    let (answer, bytes) = try connection.callForBytes("shortcuts.read", .object([:]))
    XCTAssertEqual(answer["size"], .int(3))
    XCTAssertEqual(bytes, Data([7, 8, 9]))
    server.finish()
    XCTAssertEqual(server.received[0]["method"], .string("hello"))
    XCTAssertEqual(server.received[0]["params"]?["client"], .string("shortcuts"))
    XCTAssertEqual(server.received[0]["params"]?["build"], .string("packaged"))
  }

  func testARefusedHelloIsRefused() throws {
    let server = ScriptedServer(folder: folder) { read, send in
      send(challengeFrame())
      guard let hello = read() else { return }
      send(
        json(
          #"{"jsonrpc":"2.0","id":\#(hello["id"]!.int!),"error":{"code":-32001,"message":"This client couldn't prove it is Offlane."}}"#
        ))
    }
    XCTAssertThrowsError(try connect(server)) { error in
      XCTAssertEqual(error as? ShortcutsError, .refused)
    }
    server.finish()
  }

  func testAServerThatSaysNoChallengeIsNotTheCore() throws {
    let server = ScriptedServer(folder: folder) { _, send in
      send(json(#"{"jsonrpc":"2.0","method":"event","params":{}}"#))
    }
    XCTAssertThrowsError(try connect(server)) { error in
      XCTAssertEqual(error as? ShortcutsError, .lost)
    }
    server.finish()
  }

  func testAnAnswerToAnotherCallOrMissingBytesBreaksTheConnection() throws {
    let server = ScriptedServer(folder: folder) { read, send in
      send(challengeFrame())
      guard let hello = read() else { return }
      send(json(#"{"jsonrpc":"2.0","id":\#(hello["id"]!.int!),"result":\#(welcome)}"#))
      guard let call = read() else { return }
      send(json(#"{"jsonrpc":"2.0","id":\#(call["id"]!.int! + 5),"result":{}}"#))
    }
    let connection = try connect(server)
    XCTAssertThrowsError(try connection.call("shortcuts.begin", .object([:]))) { error in
      XCTAssertEqual(error as? ShortcutsError, .lost)
    }
    XCTAssertThrowsError(try connection.call("shortcuts.begin", .object([:])))
    server.finish()
  }

  func testAnErrorAnswerKeepsTheConnection() throws {
    let server = ScriptedServer(folder: folder) { read, send in
      send(challengeFrame())
      guard let hello = read() else { return }
      send(json(#"{"jsonrpc":"2.0","id":\#(hello["id"]!.int!),"result":\#(welcome)}"#))
      guard let first = read() else { return }
      send(
        json(
          #"{"jsonrpc":"2.0","id":\#(first["id"]!.int!),"error":{"code":-32000,"message":"Nothing to work on."}}"#
        ))
      guard let second = read() else { return }
      send(json(#"{"jsonrpc":"2.0","id":\#(second["id"]!.int!),"result":{"ok":true}}"#))
    }
    let connection = try connect(server)
    XCTAssertThrowsError(try connection.call("shortcuts.getText", .object([:]))) { error in
      XCTAssertEqual(error as? ShortcutsError, .core("Nothing to work on."))
    }
    XCTAssertEqual(try connection.call("shortcuts.end", .object([:]))["ok"], .bool(true))
    server.finish()
  }

  func testACoreThatClosesMidCallIsLost() throws {
    let server = ScriptedServer(folder: folder) { read, send in
      send(challengeFrame())
      guard let hello = read() else { return }
      send(json(#"{"jsonrpc":"2.0","id":\#(hello["id"]!.int!),"result":\#(welcome)}"#))
      _ = read()
    }
    let connection = try connect(server)
    XCTAssertThrowsError(try connection.call("shortcuts.wait", .object([:]))) { error in
      XCTAssertEqual(error as? ShortcutsError, .lost)
    }
    server.finish()
  }

  func testNothingAtTheSocketIsNotRunning() {
    XCTAssertThrowsError(try UnixSocket.connect(path: folder + "/core.sock")) { error in
      XCTAssertEqual(error as? ShortcutsError, .notRunning)
    }
  }

  func testOpeningReadsTheSecretFirstAndChecksTheFolder() throws {
    var connected = false
    let connect: (String) throws -> ByteStream = { _ in
      connected = true
      throw ShortcutsError.notRunning
    }
    // No secret yet: said before anything connects.
    XCTAssertThrowsError(
      try openCore(
        home: "/Users/someone", secret: { throw ShortcutsError.notSetUp }, version: "1",
        sign: RecordingSigner().sign, connect: connect, look: { _ in nil }, uid: 501)
    ) { error in
      XCTAssertEqual(error as? ShortcutsError, .notSetUp)
    }
    XCTAssertFalse(connected)
    // A folder that isn't the person's own is never connected through.
    XCTAssertThrowsError(
      try openCore(
        home: "/Users/someone", secret: { [UInt8](repeating: 1, count: 32) }, version: "1",
        sign: RecordingSigner().sign, connect: connect,
        look: { _ in FolderLook(isLink: false, isFolder: true, owner: 0, mode: 0o40700) },
        uid: 501)
    ) { error in
      XCTAssertEqual(error as? ShortcutsError, .unreachable)
    }
    XCTAssertFalse(connected)
    // No home folder, or one too deep: unreachable.
    XCTAssertThrowsError(
      try openCore(
        home: nil, secret: { [] }, version: "1", sign: RecordingSigner().sign, connect: connect))
    XCTAssertThrowsError(
      try openCore(
        home: "/Users/" + String(repeating: "n", count: 60), secret: { [] }, version: "1",
        sign: RecordingSigner().sign, connect: connect))
    XCTAssertFalse(connected)
    // Otherwise it connects, at the socket in the person's data folder.
    var asked: String?
    XCTAssertThrowsError(
      try openCore(
        home: "/Users/someone", secret: { [UInt8](repeating: 1, count: 32) }, version: "1",
        sign: RecordingSigner().sign,
        connect: {
          asked = $0
          throw ShortcutsError.notRunning
        }, look: { _ in nil }, uid: 501))
    XCTAssertEqual(asked, "/Users/someone/Library/Application Support/Offlane/run/core.sock")
  }
}
