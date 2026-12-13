// SPDX-License-Identifier: GPL-3.0-or-later
// One connection to the core, used by one action, one call at a time: the
// challenge and `hello`, then calls and their answers. Events the core
// sends between answers are let go, as the extension follows its run by
// asking. A frame or a message that breaks the wire's rules closes the
// connection, as nothing after it can be trusted.
import Foundation

/** What an action needs of the core: calls, and calls whose answer is
 *  followed by bytes. Tests give their own. */
public protocol CoreCalls: AnyObject {
  func call(_ method: String, _ params: JSON) throws -> JSON
  func callForBytes(_ method: String, _ params: JSON) throws -> (JSON, Data)
}

public final class CoreConnection: CoreCalls {
  private let stream: ByteStream
  private var reader = FrameReader()
  private var waiting = [Frame]()
  private var nextId = 1
  private var broken = false

  public init(stream: ByteStream) {
    self.stream = stream
  }

  deinit {
    stream.close()
  }

  public func close() {
    broken = true
    stream.close()
  }

  /**
   * Answers the core's challenge and is let in as the extension. Any
   * refusal is `refused`; the core's words for it are for its log, which
   * the person never reads.
   */
  public func admit(secret: [UInt8], version: String, sign: Sign) throws {
    let challenge: Challenge
    do {
      challenge = try readChallenge(try nextMessage())
    } catch {
      // Whatever is there doesn't speak as the core does.
      close()
      throw error as? ShortcutsError ?? .lost
    }
    let params = try helloParams(
      challenge: challenge, secret: secret, version: version, sign: sign)
    let result: JSON
    do {
      result = try call("hello", params)
    } catch ShortcutsError.core {
      throw ShortcutsError.refused
    }
    try checkWelcome(result)
  }

  public func call(_ method: String, _ params: JSON) throws -> JSON {
    let (result, bytes) = try exchange(method, params)
    if bytes != nil {
      // An answer with bytes where none were asked for: the wire is out
      // of step with what the extension expects.
      close()
      throw ShortcutsError.lost
    }
    return result
  }

  public func callForBytes(_ method: String, _ params: JSON) throws -> (JSON, Data) {
    let (result, bytes) = try exchange(method, params)
    guard let bytes else {
      close()
      throw ShortcutsError.lost
    }
    return (result, bytes)
  }

  private func exchange(_ method: String, _ params: JSON) throws -> (JSON, Data?) {
    guard !broken else { throw ShortcutsError.lost }
    let id = nextId
    nextId += 1
    do {
      try stream.write(try frameBytes(.json, try requestBody(id: id, method: method, params: params)))
      while true {
        let message = try nextMessage()
        guard case .response(let answered, let outcome) = message else { continue }
        guard answered == id else { throw WireFault.badMessage }
        switch outcome {
        case .error(let error):
          throw shortcutsError(error)
        case .result(let result):
          guard announcesBinary(result) else { return (result, nil) }
          let frame = try nextFrame()
          guard frame.kind == .binary else { throw WireFault.missingBinary }
          return (result, frame.body)
        }
      }
    } catch let error as ShortcutsError {
      if case .core = error { throw error }
      close()
      throw error
    } catch {
      close()
      throw ShortcutsError.lost
    }
  }

  private func nextMessage() throws -> Incoming {
    let frame = try nextFrame()
    guard frame.kind == .json else { throw WireFault.unexpectedBinary }
    return try readIncoming(frame.body)
  }

  private func nextFrame() throws -> Frame {
    while waiting.isEmpty {
      let bytes = try stream.read(max: 256 * 1024)
      if bytes.isEmpty { throw WireFault.closed }
      waiting = try reader.push(bytes)
    }
    return waiting.removeFirst()
  }
}

/** A connection to the core, let in, or the reason it can't be. */
public func openCore(
  home: String?,
  secret: () throws -> [UInt8],
  version: String,
  sign: Sign,
  connect: (String) throws -> ByteStream = { try UnixSocket.connect(path: $0) },
  look: (String) -> FolderLook? = lookAt,
  uid: UInt32 = UInt32(getuid())
) throws -> CoreConnection {
  guard let home, let path = coreSocketPath(home: home) else {
    throw ShortcutsError.unreachable
  }
  let folder = (path as NSString).deletingLastPathComponent
  guard folderMayBeUsed(look(folder), uid: uid) else { throw ShortcutsError.unreachable }
  // The secret is read before connecting, so a Mac where it isn't there
  // yet is told so without the core counting a failed hello against it.
  let key = try secret()
  let connection = CoreConnection(stream: try connect(path))
  do {
    try connection.admit(secret: key, version: version, sign: sign)
  } catch {
    connection.close()
    throw error
  }
  return connection
}
