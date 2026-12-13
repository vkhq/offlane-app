// SPDX-License-Identifier: GPL-3.0-or-later
// How the extension says who it is. The core's first message on a
// connection is a challenge: 32 random bytes and the connection's id. The
// extension answers with `hello`, naming itself `shortcuts` and carrying
// HMAC-SHA256, under its own secret, of the nonce's bytes followed by the
// id's UTF-8 bytes. The secret is the extension's alone, never the app's
// or the launcher's, and lets in far less than theirs.
import Foundation

/** The wire versions the extension speaks, lowest and highest. */
public let wireProtocol = (lowest: 1, highest: 1)

/** The kind of client the extension says it is. */
public let shortcutsClient = "shortcuts"

/** Bytes in the challenge's nonce and in the extension's secret. */
public let secretBytes = 32

/** Signs `message` with `key`: HMAC-SHA256. Given by the extension, which
 *  has CryptoKit, so the rest is tested without it. */
public typealias Sign = (_ key: [UInt8], _ message: [UInt8]) -> [UInt8]

public struct Challenge: Equatable {
  public let nonce: [UInt8]
  public let connection: String
}

/** Printable text, short: what the core sends as a connection's id. */
func isPrintable(_ text: String, max: Int) -> Bool {
  !text.isEmpty && text.utf16.count <= max
    && text.unicodeScalars.allSatisfy { $0.value >= 0x20 && $0.value != 0x7f }
}

public func hexBytes(_ text: String) -> [UInt8]? {
  let digits = Array(text.utf8)
  guard digits.count % 2 == 0 else { return nil }
  var bytes = [UInt8]()
  bytes.reserveCapacity(digits.count / 2)
  func value(_ digit: UInt8) -> UInt8? {
    switch digit {
    case UInt8(ascii: "0")...UInt8(ascii: "9"): return digit - UInt8(ascii: "0")
    case UInt8(ascii: "a")...UInt8(ascii: "f"): return digit - UInt8(ascii: "a") + 10
    default: return nil
    }
  }
  var at = 0
  while at < digits.count {
    guard let high = value(digits[at]), let low = value(digits[at + 1]) else { return nil }
    bytes.append(high << 4 | low)
    at += 2
  }
  return bytes
}

public func hexText(_ bytes: [UInt8]) -> String {
  let digits = Array("0123456789abcdef".utf8)
  var text = [UInt8]()
  text.reserveCapacity(bytes.count * 2)
  for byte in bytes {
    text.append(digits[Int(byte >> 4)])
    text.append(digits[Int(byte & 0x0f)])
  }
  return String(decoding: text, as: UTF8.self)
}

/** The challenge, from the core's first message; anything else on a new
 *  connection isn't a core the extension will talk to. */
public func readChallenge(_ message: Incoming) throws -> Challenge {
  guard case .notification("challenge", let params?) = message,
    let nonceText = params["nonce"]?.string,
    let nonce = hexBytes(nonceText), nonce.count == secretBytes,
    let connection = params["connection"]?.string,
    isPrintable(connection, max: 256)
  else { throw WireFault.badMessage }
  return Challenge(nonce: nonce, connection: connection)
}

/** What the proof covers: the nonce's bytes, then the connection's id. */
public func challengeBytes(_ challenge: Challenge) -> [UInt8] {
  challenge.nonce + Array(challenge.connection.utf8)
}

/**
 * `hello`'s params, answering this challenge. The extension is only ever
 * part of a packaged, signed app (a development core reads a development
 * secret the sandbox keeps from it), so its build is always `packaged`.
 */
public func helloParams(
  challenge: Challenge,
  secret: [UInt8],
  version: String,
  sign: Sign
) throws -> JSON {
  guard secret.count == secretBytes else { throw ShortcutsError.notSetUp }
  let proof = sign(secret, challengeBytes(challenge))
  guard proof.count == 32 else { throw ShortcutsError.notSetUp }
  // A version the core would refuse is sent as one it reads, as it only
  // names the extension in the core's log.
  let shown = isPrintable(version, max: 64) ? version : "0.0.0"
  return .object([
    "protocol": .array([.int(wireProtocol.lowest), .int(wireProtocol.highest)]),
    "client": .string(shortcutsClient),
    "version": .string(shown),
    "build": .string("packaged"),
    "proof": .string(hexText(proof)),
  ])
}

/** Checks the core's answer to `hello` let the extension in as itself,
 *  with its own scope. */
public func checkWelcome(_ result: JSON) throws {
  guard result["principal"]?["kind"] == .string(shortcutsClient),
    result["scopes"]?.array?.contains(.string("shortcuts")) == true
  else { throw ShortcutsError.refused }
}
