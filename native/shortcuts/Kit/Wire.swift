// SPDX-License-Identifier: GPL-3.0-or-later
// The core's wire, as the extension speaks it: frames of a 4-byte
// big-endian length, one byte for the kind, then the body, which is a
// JSON-RPC 2.0 message or, after an answer that says so, raw bytes. The
// limits are the core's own, so the extension refuses what the core would
// never send rather than keep it.
import Foundation

public enum FrameKind: UInt8 {
  case json = 0
  case binary = 1

  /** The largest body of this kind. */
  public var limit: Int {
    switch self {
    case .json: return 1024 * 1024
    case .binary: return 16 * 1024 * 1024
    }
  }
}

/** The bytes before each body: the length, then the kind. */
public let frameHeaderBytes = 5

public struct Frame: Equatable {
  public let kind: FrameKind
  public let body: Data

  public init(kind: FrameKind, body: Data) {
    self.kind = kind
    self.body = body
  }
}

/** Something on the wire that breaks its rules. Nothing after it can be
 *  trusted to start where a frame starts, so the connection is closed. */
public enum WireFault: Error, Equatable {
  case tooLarge
  case badKind
  case badMessage
  case unexpectedBinary
  case missingBinary
  case closed
}

/** One frame, ready to send. */
public func frameBytes(_ kind: FrameKind, _ body: Data) throws -> Data {
  guard body.count <= kind.limit else { throw WireFault.tooLarge }
  let length = UInt32(body.count)
  var bytes = Data(capacity: frameHeaderBytes + body.count)
  bytes.append(UInt8(truncatingIfNeeded: length >> 24))
  bytes.append(UInt8(truncatingIfNeeded: length >> 16))
  bytes.append(UInt8(truncatingIfNeeded: length >> 8))
  bytes.append(UInt8(truncatingIfNeeded: length))
  bytes.append(kind.rawValue)
  bytes.append(body)
  return bytes
}

/**
 * Turns the bytes read from the socket into frames, however they were cut.
 * A frame announcing more than its kind's limit, or of a kind there is no
 * such thing as, is refused as soon as its header is in, before any of its
 * body is kept.
 */
public struct FrameReader {
  private var buffer = [UInt8]()
  private var start = 0

  public init() {}

  public mutating func push(_ bytes: Data) throws -> [Frame] {
    buffer.append(contentsOf: bytes)
    var frames = [Frame]()
    while buffer.count - start >= frameHeaderBytes {
      let length =
        Int(buffer[start]) << 24 | Int(buffer[start + 1]) << 16
        | Int(buffer[start + 2]) << 8 | Int(buffer[start + 3])
      guard let kind = FrameKind(rawValue: buffer[start + 4]) else {
        throw WireFault.badKind
      }
      guard length <= kind.limit else { throw WireFault.tooLarge }
      let end = start + frameHeaderBytes + length
      guard buffer.count >= end else { break }
      frames.append(Frame(kind: kind, body: Data(buffer[(start + frameHeaderBytes)..<end])))
      start = end
    }
    // What has been read is let go once it is a good part of what is kept,
    // so a long run of small frames doesn't copy the rest each time.
    if start > 0 && (start == buffer.count || start > 64 * 1024) {
      buffer.removeFirst(start)
      start = 0
    }
    return frames
  }
}

/** An error the core answered with: its words are for a person. */
public struct CoreError: Error, Equatable {
  public let code: Int
  public let message: String

  public init(code: Int, message: String) {
    self.code = code
    self.message = message
  }

  public static let unauthenticated = -32001
  public static let forbidden = -32003
}

/** A message from the core, after its checks. */
public enum Incoming: Equatable {
  case response(id: Int, outcome: Outcome)
  case notification(method: String, params: JSON?)

  public enum Outcome: Equatable {
    case result(JSON)
    case error(CoreError)
  }
}

/**
 * Reads one JSON frame's body as a message from the core: an answer or a
 * notification. A request (the core never asks the extension anything),
 * a batch, or anything not of JSON-RPC 2.0's shape is refused.
 */
public func readIncoming(_ body: Data) throws -> Incoming {
  guard let value = try? JSON.decode(body), let fields = value.object,
    fields["jsonrpc"] == .string("2.0")
  else { throw WireFault.badMessage }
  if let method = fields["method"] {
    guard let name = method.string, fields["id"] == nil else { throw WireFault.badMessage }
    return .notification(method: name, params: fields["params"])
  }
  guard let id = fields["id"]?.int else { throw WireFault.badMessage }
  switch (fields["result"], fields["error"]) {
  case (let result?, nil):
    return .response(id: id, outcome: .result(result))
  case (nil, let error?):
    guard let code = error["code"]?.int, let message = error["message"]?.string else {
      throw WireFault.badMessage
    }
    return .response(id: id, outcome: .error(CoreError(code: code, message: message)))
  default:
    throw WireFault.badMessage
  }
}

/** A request's body. */
public func requestBody(id: Int, method: String, params: JSON) throws -> Data {
  try JSON.object([
    "jsonrpc": .string("2.0"),
    "id": .int(id),
    "method": .string(method),
    "params": params,
  ]).encoded()
}

/** Whether an answer says one binary frame follows it. */
public func announcesBinary(_ result: JSON) -> Bool {
  result["binary"] == .bool(true)
}
