// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest

@testable import ShortcutsKit

final class WireTests: XCTestCase {
  func testAFrameIsItsLengthThenItsKindThenItsBody() throws {
    let bytes = try frameBytes(.json, Data("{}".utf8))
    XCTAssertEqual(Array(bytes), [0, 0, 0, 2, 0, 0x7b, 0x7d])
  }

  func testFramesAreFoundHoweverTheBytesWereCut() throws {
    var whole = try frameBytes(.json, Data("{\"a\":1}".utf8))
    whole.append(try frameBytes(.binary, Data([1, 2, 3])))
    var reader = FrameReader()
    var frames = [Frame]()
    for byte in whole { frames += try reader.push(Data([byte])) }
    XCTAssertEqual(
      frames,
      [
        Frame(kind: .json, body: Data("{\"a\":1}".utf8)),
        Frame(kind: .binary, body: Data([1, 2, 3])),
      ])
  }

  func testAFrameOverItsLimitIsRefusedFromItsHeaderAlone() {
    var reader = FrameReader()
    let header = Data([0x00, 0x10, 0x00, 0x01, 0])  // 1 MiB + 1, JSON
    XCTAssertThrowsError(try reader.push(header)) { error in
      XCTAssertEqual(error as? WireFault, .tooLarge)
    }
    var binary = FrameReader()
    XCTAssertNoThrow(try binary.push(Data([0x00, 0x10, 0x00, 0x01, 1])))
    XCTAssertThrowsError(try FrameReader().pushed(Data([0x01, 0x00, 0x00, 0x01, 1])))
  }

  func testAFrameOfNoKnownKindIsRefused() {
    XCTAssertThrowsError(try FrameReader().pushed(Data([0, 0, 0, 0, 7]))) { error in
      XCTAssertEqual(error as? WireFault, .badKind)
    }
  }

  func testSendingMoreThanTheLimitIsRefused() {
    XCTAssertThrowsError(try frameBytes(.json, Data(count: 1024 * 1024 + 1)))
  }

  func testAnswersAndNotificationsAreRead() throws {
    XCTAssertEqual(
      try readIncoming(Data(#"{"jsonrpc":"2.0","id":4,"result":{"task":"x"}}"#.utf8)),
      .response(id: 4, outcome: .result(.object(["task": .string("x")]))))
    XCTAssertEqual(
      try readIncoming(
        Data(#"{"jsonrpc":"2.0","id":5,"error":{"code":-32000,"message":"No."}}"#.utf8)),
      .response(id: 5, outcome: .error(CoreError(code: -32000, message: "No."))))
    XCTAssertEqual(
      try readIncoming(Data(#"{"jsonrpc":"2.0","method":"event","params":{}}"#.utf8)),
      .notification(method: "event", params: .object([:])))
  }

  func testWhatIsntAMessageIsRefused() {
    for text in [
      "[]", "{}", #"{"jsonrpc":"1.0","id":1,"result":1}"#, #"{"jsonrpc":"2.0","id":1}"#,
      #"{"jsonrpc":"2.0","id":1,"result":1,"error":{"code":1,"message":"x"}}"#,
      #"{"jsonrpc":"2.0","id":"1","result":1}"#, #"{"jsonrpc":"2.0","id":1,"error":{}}"#,
      #"{"jsonrpc":"2.0","id":1,"method":"ask"}"#, "not json",
    ] {
      XCTAssertThrowsError(try readIncoming(Data(text.utf8)), text)
    }
  }

  func testARequestIsWrittenWithWholeNumbers() throws {
    let body = try requestBody(
      id: 3, method: "shortcuts.write", params: .object(["offset": .int(524288)]))
    XCTAssertEqual(
      String(decoding: body, as: UTF8.self),
      #"{"id":3,"jsonrpc":"2.0","method":"shortcuts.write","params":{"offset":524288}}"#)
  }

  func testOnlyTrueAnnouncesBytes() throws {
    XCTAssertTrue(announcesBinary(try JSON.decode(Data(#"{"binary":true}"#.utf8))))
    XCTAssertFalse(announcesBinary(try JSON.decode(Data(#"{"binary":1}"#.utf8))))
    XCTAssertFalse(announcesBinary(try JSON.decode(Data(#"{}"#.utf8))))
  }
}

extension FrameReader {
  fileprivate func pushed(_ bytes: Data) throws -> [Frame] {
    var reader = self
    return try reader.push(bytes)
  }
}
