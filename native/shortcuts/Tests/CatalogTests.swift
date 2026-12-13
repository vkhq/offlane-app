// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest

@testable import ShortcutsKit

let catalog = try! JSON.decode(
  Data(
    #"""
    [
      {"id":"resize-image","name":"Resize Image","group":"images","accepts":["image"],"takes":"files","reason":null,
       "options":{
         "width":{"kind":"number","label":"Width","value":800},
         "format":{"kind":"select","label":"Format","options":["Same","PNG","JPEG"],"value":"Same"},
         "keepMeta":{"kind":"toggle","label":"Keep Location","value":false},
         "password":{"kind":"password","label":"Password"},
         "logo":{"kind":"file","label":"Logo","accept":"image"},
         "note":{"kind":"info","label":"Note","value":"x"},
         "raw":{"kind":"text","label":"Raw","value":"","rawOnly":true},
         "caption":{"kind":"text","label":"Caption…","value":""}
       }},
      {"id":"download-video","name":"Download Video","group":"video","accepts":[],"takes":"links","reason":null,"options":{}},
      {"id":"remove-background","name":"Remove Background","group":"images","accepts":["image"],"takes":"files",
       "reason":"This needs macOS 14.","options":{}},
      {"id":"compress-pdf","name":"Compress PDF","group":"pdf","accepts":["pdf"],"takes":"both","options":{}}
    ]
    """#.utf8))

final class CatalogTests: XCTestCase {
  func testOnlyToolsThatRunOnFilesNowAreOffered() throws {
    let tools = try readTools(catalog)
    XCTAssertEqual(tools.map(\.id), ["compress-pdf", "resize-image"])
    XCTAssertThrowsError(try readTools(.object([:])))
  }

  func testOnlyOptionsALineCanSetAreOffered() throws {
    let resize = try readTools(catalog)[1]
    XCTAssertEqual(resize.options.map(\.key), ["caption", "format", "keepMeta", "width"])
    XCTAssertEqual(optionsHint(resize), "Caption…, Format, Keep Location, Width")
    XCTAssertEqual(optionsHint(try readTools(catalog)[0]), "No options")
  }

  func testLinesSetValuesByLabelOrKey() throws {
    let resize = try readTools(catalog)[1]
    let values = try valuesFrom(
      "Width: 1,200\n\n  format = png\nkeep location: Yes\nCaption: Hello: there", tool: resize)
    XCTAssertEqual(
      values,
      .object([
        "width": .int(1200), "format": .string("PNG"), "keepMeta": .bool(true),
        "caption": .string("Hello: there"),
      ]))
    XCTAssertEqual(try valuesFrom("width: 2.5", tool: resize), .object(["width": .double(2.5)]))
    XCTAssertEqual(try valuesFrom("", tool: resize), .object([:]))
  }

  func testWhatALineCantSetIsRefusedByName() throws {
    let resize = try readTools(catalog)[1]
    let refusals: [(String, String)] = [
      ("Height: 3", "Resize Image has no option called “Height”."),
      ("Password: x", "Resize Image has no option called “Password”."),
      ("Logo: a.png", "Resize Image has no option called “Logo”."),
      ("Raw: x", "Resize Image has no option called “Raw”."),
      ("Format: GIF", "Format can be Same, PNG, JPEG."),
      ("Keep Location: maybe", "Keep Location can be On or Off."),
      ("Width: wide", "Width must be a number."),
      ("Width: 1\nwidth: 2", "Width is set twice."),
      ("Caption:", "Caption… needs a value."),
      ("just words", "Write each option as “Name: Value”. “just words” isn’t."),
    ]
    for (text, words) in refusals {
      XCTAssertThrowsError(try valuesFrom(text, tool: resize), text) { error in
        XCTAssertEqual(error.localizedDescription, words)
      }
    }
  }

  func testRecipesAreReadByName() throws {
    let idA = String(repeating: "a", count: 32)
    let idB = String(repeating: "b", count: 32)
    let answer = try JSON.decode(
      Data(
        #"{"recipes":[{"id":"\#(idB)","name":"Video for Email","accepts":["video"]},{"id":"\#(idA)","name":"clean voice","accepts":[]},{"name":"no id"},{"id":"../x","name":"Odd"}]}"#
          .utf8))
    XCTAssertEqual(
      try readRecipes(answer),
      [RecipeChoice(id: idA, name: "clean voice"), RecipeChoice(id: idB, name: "Video for Email")])
    XCTAssertThrowsError(try readRecipes(.array([])))
  }
}
