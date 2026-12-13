// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest

@testable import ShortcutsKit

final class ActionTests: XCTestCase {
  var folder: URL!

  override func setUpWithError() throws {
    folder = FileManager.default.temporaryDirectory.appendingPathComponent(
      "shortcuts-test-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  }

  override func tearDownWithError() throws {
    try? FileManager.default.removeItem(at: folder)
  }

  func testARecipeRunsOnTheBytesGivenAndItsResultsComeBack() throws {
    let core = FakeCore()
    let made = Data((0..<20_000).map { UInt8($0 % 251) })
    core.results = [made]
    core.waits = [
      .object(["state": .string("running"), "progress": .int(40)]),
      doneWith([("Clip small.mp4", made.count)]),
    ]
    var seen = [Double]()
    let action = Action(core: core, folder: folder, progress: { seen.append($0) })
    let input = Data((0..<(writePieceBytes * 2 + 5)).map { UInt8($0 % 7) })
    let result = try action.run(
      .recipe(id: "r1"), files: [BytesSource(name: "Clip.mp4", bytes: input)])

    XCTAssertEqual(core.given.map(\.name), ["Clip.mp4"])
    XCTAssertEqual(core.given[0].bytes, input)
    XCTAssertEqual(core.calls.filter { $0 == "shortcuts.write" }.count, 3)
    XCTAssertEqual(core.started?.method, "shortcuts.runRecipe")
    XCTAssertEqual(core.started?.params["recipe"], .string("r1"))
    XCTAssertEqual(result.files.map(\.lastPathComponent), ["Clip small.mp4"])
    XCTAssertEqual(try Data(contentsOf: result.files[0]), made)
    XCTAssertNil(result.text)
    XCTAssertTrue(core.ended)
    XCTAssertEqual(seen.last, 1)
    XCTAssertEqual(seen, seen.sorted(), "progress only goes forward")
  }

  func testAToolRunsWithItsValues() throws {
    let core = FakeCore()
    core.results = [Data("x".utf8)]
    core.waits = [doneWith([("a.png", 1)])]
    _ = try Action(core: core, folder: folder).run(
      .tool(id: "resize-image", values: .object(["width": .int(800)])),
      files: [BytesSource(name: "a.png", bytes: Data([1]))])
    XCTAssertEqual(core.started?.method, "shortcuts.runTool")
    XCTAssertEqual(core.started?.params["tool"], .string("resize-image"))
    XCTAssertEqual(core.started?.params["values"], .object(["width": .int(800)]))
  }

  func testAnEmptyFileIsHandedOverWithNoPieces() throws {
    let core = FakeCore()
    core.waits = [doneWith([])]
    _ = try Action(core: core, folder: folder).run(
      .text, files: [BytesSource(name: "empty.pdf", bytes: Data())])
    XCTAssertEqual(core.given.map(\.size), [0])
    XCTAssertFalse(core.calls.contains("shortcuts.write"))
  }

  func testGetTextGivesTheAnswersText() throws {
    let core = FakeCore()
    core.results = [Data("Hello".utf8)]
    core.waits = [doneWith([("scan.txt", 5)], text: "Hello")]
    let result = try Action(core: core, folder: folder).run(
      .text, files: [BytesSource(name: "scan.png", bytes: Data([1, 2]))])
    XCTAssertEqual(core.started?.method, "shortcuts.getText")
    XCTAssertEqual(result.text, "Hello")
  }

  func testTextTheAnswerCutShortIsReadWholeFromItsFiles() throws {
    let core = FakeCore()
    let first = String(repeating: "a", count: 700) + "\n\n"
    let second = "ünïcode text"
    core.results = [Data(first.utf8), Data("%PDF".utf8), Data(second.utf8)]
    core.readLength = 100  // read back in many small pieces
    core.waits = [
      doneWith(
        [("one.txt", first.utf8.count), ("two.pdf", 4), ("three.TXT", second.utf8.count)],
        text: "aaa", cut: true)
    ]
    let result = try Action(core: core, folder: folder).run(
      .text, files: [BytesSource(name: "one.png", bytes: Data([1]))])
    XCTAssertEqual(result.text, String(repeating: "a", count: 700) + "\n\n" + second)
  }

  func testTwoResultsOfOneNameKeepIt() throws {
    let core = FakeCore()
    core.results = [Data("1".utf8), Data("2".utf8)]
    core.waits = [doneWith([("page.png", 1), ("page.png", 1)])]
    let result = try Action(core: core, folder: folder).run(
      .recipe(id: "r"), files: [BytesSource(name: "a.pdf", bytes: Data([1]))])
    XCTAssertEqual(result.files.map(\.lastPathComponent), ["page.png", "page.png"])
    XCTAssertNotEqual(result.files[0], result.files[1])
    XCTAssertEqual(try result.files.map { try Data(contentsOf: $0) }, [Data("1".utf8), Data("2".utf8)])
  }

  func testAResultsNameNeverReachesOutsideTheFolder() throws {
    let core = FakeCore()
    core.results = [Data("x".utf8)]
    core.waits = [doneWith([("../../escape.txt", 1)])]
    let result = try Action(core: core, folder: folder).run(
      .recipe(id: "r"), files: [BytesSource(name: "a.pdf", bytes: Data([1]))])
    XCTAssertTrue(result.files[0].path.hasPrefix(folder.path + "/"))
    XCTAssertEqual(result.files[0].lastPathComponent, "-..-escape.txt")
  }

  func testNothingIsHandedOverPastTheLimits() {
    let core = FakeCore()
    let action = Action(core: core, folder: folder)
    XCTAssertThrowsError(try action.run(.text, files: []))
    let many = (0...maxActionFiles).map { BytesSource(name: "\($0).png", bytes: Data([1])) }
    XCTAssertThrowsError(try action.run(.text, files: many)) { error in
      XCTAssertEqual(error.localizedDescription, "An action takes 100 files at most.")
    }
    XCTAssertThrowsError(try action.run(.text, files: [Huge()]))
    XCTAssertEqual(core.calls, [], "nothing reached the core")
  }

  func testAStoppedShortcutEndsItsTaskWhichStopsTheRun() {
    let core = FakeCore()
    var stop = false
    core.waits = [.object(["state": .string("running"), "progress": .int(10)])]
    core.onWait = { stop = true }
    let action = Action(core: core, folder: folder, stopped: { stop })
    XCTAssertThrowsError(
      try action.run(.recipe(id: "r"), files: [BytesSource(name: "a.png", bytes: Data([1]))])
    ) { error in
      XCTAssertEqual(error as? ShortcutsError, .stopped)
    }
    XCTAssertTrue(core.ended)
    XCTAssertEqual(core.calls.last, "shortcuts.end")
  }

  func testStoppedWhileHandingOverEndsTheTaskToo() {
    let core = FakeCore()
    var pieces = 0
    let action = Action(
      core: core, folder: folder,
      stopped: {
        pieces += 1
        return pieces > 2
      })
    let big = BytesSource(name: "big.mov", bytes: Data(count: writePieceBytes * 4))
    XCTAssertThrowsError(try action.run(.recipe(id: "r"), files: [big]))
    XCTAssertNil(core.started)
    XCTAssertTrue(core.ended)
  }

  func testARefusalFromTheCoreIsSaidInItsWordsAndTheTaskEnds() {
    let core = FakeCore()
    core.failing = ("shortcuts.runRecipe", .core("Compress doesn’t take a.txt."))
    XCTAssertThrowsError(
      try Action(core: core, folder: folder).run(
        .recipe(id: "r"), files: [BytesSource(name: "a.txt", bytes: Data([1]))])
    ) { error in
      XCTAssertEqual(error.localizedDescription, "Compress doesn’t take a.txt.")
    }
    XCTAssertTrue(core.ended)
  }

  func testARunThatMadeNothingSaysWhyByTheFilesNameAlone() {
    let core = FakeCore()
    core.waits = [
      .object([
        "state": .string("failed"), "progress": .int(100), "results": .array([]),
        "failed": .array([
          .object([
            "file": .string("/Users/someone/Library/x/in/0/a.mov"),
            "error": .string("This video has no sound."),
          ])
        ]),
      ])
    ]
    XCTAssertThrowsError(
      try Action(core: core, folder: folder).run(
        .recipe(id: "r"), files: [BytesSource(name: "a.mov", bytes: Data([1]))])
    ) { error in
      XCTAssertEqual(error.localizedDescription, "a.mov: This video has no sound.")
    }
  }

  func testARunThatMadeSomethingGivesItBackThoughSomeFilesFailed() throws {
    let core = FakeCore()
    core.results = [Data("ok".utf8)]
    core.waits = [
      .object([
        "state": .string("done"), "progress": .int(100),
        "results": .array([.object(["name": .string("b.png"), "size": .int(2)])]),
        "failed": .array([.object(["file": .string("a.png"), "error": .string("Broken.")])]),
      ])
    ]
    let result = try Action(core: core, folder: folder).run(
      .recipe(id: "r"),
      files: [
        BytesSource(name: "a.png", bytes: Data([1])), BytesSource(name: "b.png", bytes: Data([2])),
      ])
    XCTAssertEqual(result.files.count, 1)
  }

  func testACancelledRunIsStopped() {
    let core = FakeCore()
    core.waits = [.object(["state": .string("cancelled"), "progress": .int(50)])]
    XCTAssertThrowsError(
      try Action(core: core, folder: folder).run(
        .recipe(id: "r"), files: [BytesSource(name: "a.png", bytes: Data([1]))])
    ) { error in
      XCTAssertEqual(error as? ShortcutsError, .stopped)
    }
  }

  func testAWaitingRunIsNotAskedAboutForever() {
    let core = FakeCore()
    core.waits = [.object(["state": .string("waiting"), "progress": .int(0)])]
    XCTAssertThrowsError(
      try Action(core: core, folder: folder).run(
        .recipe(id: "r"), files: [BytesSource(name: "a.png", bytes: Data([1]))]))
    XCTAssertTrue(core.ended)
  }

  func testAFileThatShrinksWhileHandedOverIsSaidSo() {
    let core = FakeCore()
    XCTAssertThrowsError(
      try Action(core: core, folder: folder).run(.recipe(id: "r"), files: [Shrinking()])
    ) { error in
      XCTAssertEqual(
        error.localizedDescription, "shrinking.mov changed while it was being handed over.")
    }
    XCTAssertTrue(core.ended)
  }

  func testATaskIdThatIsntOneIsRefused() {
    final class OddCore: CoreCalls {
      func call(_ method: String, _ params: JSON) throws -> JSON {
        .object(["task": .string("../etc")])
      }
      func callForBytes(_ method: String, _ params: JSON) throws -> (JSON, Data) {
        throw ShortcutsError.lost
      }
    }
    XCTAssertThrowsError(
      try Action(core: OddCore(), folder: folder).run(
        .text, files: [BytesSource(name: "a.png", bytes: Data([1]))]))
  }

  func testAFileOnDiskIsReadInPieces() throws {
    let file = folder.appendingPathComponent("given.bin")
    let bytes = Data((0..<(writePieceBytes + 10)).map { UInt8($0 % 13) })
    try bytes.write(to: file)
    let source = try FileAtSource(name: "given.bin", url: file)
    XCTAssertEqual(source.size, bytes.count)
    let core = FakeCore()
    core.waits = [doneWith([])]
    _ = try Action(core: core, folder: folder).run(.text, files: [source])
    XCTAssertEqual(core.given[0].bytes, bytes)
  }

  func testNamesAreKeptWithinWhatACallCarries() {
    XCTAssertEqual(givenName("  "), "File")
    XCTAssertEqual(givenName(" a.png "), "a.png")
    XCTAssertEqual(givenName(String(repeating: "é", count: 2000)).utf16.count, 1024)
    XCTAssertEqual(resultName(".hidden"), "hidden")
    XCTAssertEqual(resultName("a/b:c\u{0}.txt"), "a-b-c-.txt")
    XCTAssertEqual(resultName("..."), "Result")
  }

  func testRunStatesAreRead() throws {
    XCTAssertThrowsError(try readRunState(.object(["state": .string("odd"), "progress": .int(1)])))
    XCTAssertThrowsError(try readRunState(.object(["state": .string("done")])))
    XCTAssertThrowsError(
      try readRunState(
        .object([
          "state": .string("done"), "progress": .int(1),
          "results": .array([.object(["name": .string("a"), "size": .int(-1)])]),
        ])))
    XCTAssertEqual(
      try readRunState(.object(["state": .string("running"), "progress": .int(140)])).progress, 100)
  }

  func testTextsAreJoinedAsTheCoreJoinsThem() {
    XCTAssertEqual(joinTexts(["one  \n", "two"]), "one\n\ntwo")
    XCTAssertEqual(joinTexts([]), "")
  }
}

/** A file larger than an action takes, without holding its bytes. */
struct Huge: FileSource {
  let name = "huge.mov"
  let size = maxActionFileBytes + 1
  func read(at offset: Int, count: Int) throws -> Data { Data() }
}

/** A file that says it is larger than what can be read of it. */
struct Shrinking: FileSource {
  let name = "shrinking.mov"
  let size = 10
  func read(at offset: Int, count: Int) throws -> Data {
    offset == 0 ? Data([1, 2, 3]) : Data()
  }
}
