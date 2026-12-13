// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest

@testable import ShortcutsKit

/** A stand-in for HMAC-SHA256 that records what it was asked to sign. */
final class RecordingSigner {
  var key: [UInt8] = []
  var message: [UInt8] = []

  func sign(_ key: [UInt8], _ message: [UInt8]) -> [UInt8] {
    self.key = key
    self.message = message
    return [UInt8](repeating: 0xab, count: 32)
  }
}

let nonceHex = String(repeating: "0f", count: 32)

func challengeMessage(nonce: String = nonceHex, connection: String = "c-1") -> Incoming {
  .notification(
    method: "challenge",
    params: .object(["nonce": .string(nonce), "connection": .string(connection)]))
}

final class HandshakeTests: XCTestCase {
  func testHexGoesBothWays() {
    XCTAssertEqual(hexBytes("00ff10"), [0, 255, 16])
    XCTAssertEqual(hexText([0, 255, 16]), "00ff10")
    XCTAssertNil(hexBytes("0"))
    XCTAssertNil(hexBytes("0G"))
    XCTAssertNil(hexBytes("FF"))  // the core writes lower case only
  }

  func testTheChallengeIsRead() throws {
    let challenge = try readChallenge(challengeMessage())
    XCTAssertEqual(challenge.nonce, [UInt8](repeating: 0x0f, count: 32))
    XCTAssertEqual(challenge.connection, "c-1")
  }

  func testAnythingButAChallengeFirstIsRefused() {
    let wrong: [Incoming] = [
      .response(id: 1, outcome: .result(.null)),
      .notification(method: "event", params: .object([:])),
      challengeMessage(nonce: "00"),
      challengeMessage(nonce: String(repeating: "zz", count: 32)),
      challengeMessage(connection: ""),
      challengeMessage(connection: "a\nb"),
      challengeMessage(connection: String(repeating: "x", count: 257)),
    ]
    for message in wrong {
      XCTAssertThrowsError(try readChallenge(message), "\(message)")
    }
  }

  func testTheProofCoversTheNonceThenTheConnection() throws {
    let signer = RecordingSigner()
    let secret = [UInt8](repeating: 7, count: 32)
    let params = try helloParams(
      challenge: try readChallenge(challengeMessage(connection: "conn")), secret: secret,
      version: "1.2.3", sign: signer.sign)
    XCTAssertEqual(signer.key, secret)
    XCTAssertEqual(signer.message, [UInt8](repeating: 0x0f, count: 32) + Array("conn".utf8))
    XCTAssertEqual(
      params,
      .object([
        "protocol": .array([.int(1), .int(1)]),
        "client": .string("shortcuts"),
        "version": .string("1.2.3"),
        "build": .string("packaged"),
        "proof": .string(String(repeating: "ab", count: 32)),
      ]))
  }

  func testASecretOfTheWrongSizeIsNoSecret() {
    XCTAssertThrowsError(
      try helloParams(
        challenge: try readChallenge(challengeMessage()), secret: [1, 2, 3], version: "1",
        sign: RecordingSigner().sign)
    ) { error in
      XCTAssertEqual(error as? ShortcutsError, .notSetUp)
    }
  }

  func testAVersionTheCoreWouldRefuseIsSentAsOneItReads() throws {
    let params = try helloParams(
      challenge: try readChallenge(challengeMessage()),
      secret: [UInt8](repeating: 1, count: 32), version: "1.0\n",
      sign: RecordingSigner().sign)
    XCTAssertEqual(params["version"], .string("0.0.0"))
  }

  func testOnlyAWelcomeAsTheExtensionIsTaken() {
    XCTAssertNoThrow(
      try checkWelcome(
        .object([
          "principal": .object(["kind": .string("shortcuts")]),
          "scopes": .array([.string("shortcuts"), .string("catalog.read")]),
        ])))
    XCTAssertThrowsError(
      try checkWelcome(
        .object([
          "principal": .object(["kind": .string("app")]),
          "scopes": .array([.string("shortcuts")]),
        ])))
    XCTAssertThrowsError(
      try checkWelcome(
        .object([
          "principal": .object(["kind": .string("shortcuts")]),
          "scopes": .array([.string("catalog.read")]),
        ])))
  }
}
