// SPDX-License-Identifier: GPL-3.0-or-later
// What Run Recipe and Run Tool offer to choose from, read from the core's
// answers: the kept recipes, and the tools that run on files. Run Tool's
// options come as lines of text, "Quality: High", which are matched to the
// tool's own options here and checked again by the core as any run's are.
import Foundation

public struct RecipeChoice: Equatable {
  public let id: String
  public let name: String
}

/** The recipes `shortcuts.recipes` answered with, by name. */
public func readRecipes(_ answer: JSON) throws -> [RecipeChoice] {
  guard let list = answer["recipes"]?.array else { throw ShortcutsError.lost }
  return list.compactMap { entry -> RecipeChoice? in
    // A recipe's id is 32 hex digits, as a task's is; one that isn't would
    // only be refused when the action runs.
    guard let id = entry["id"]?.string, let name = entry["name"]?.string, isTaskId(id) else {
      return nil
    }
    return RecipeChoice(id: id, name: name)
  }.sorted { byName($0.name, $1.name) }
}

public struct ToolOption: Equatable {
  public let key: String
  public let label: String
  public let kind: String
  /** A choice's words, for a select. */
  public let choices: [String]
}

public struct ToolChoice: Equatable {
  public let id: String
  public let name: String
  public let options: [ToolOption]
}

/** Kinds of option set from Shortcuts by a line of text. */
let settable: Set<String> = [
  "select", "toggle", "number", "slider", "text", "colour", "engine", "macChoice", "editor",
]

/**
 * The tools `catalog.list` answered with that can run on files now: not
 * one that takes only links, and not one the Mac can't run (it says why).
 * Each with the options a line can set.
 */
public func readTools(_ answer: JSON) throws -> [ToolChoice] {
  guard let list = answer.array else { throw ShortcutsError.lost }
  return list.compactMap { entry -> ToolChoice? in
    guard let id = entry["id"]?.string, let name = entry["name"]?.string,
      entry["takes"]?.string != "links",
      entry["reason"] == nil || entry["reason"] == .null,
      !(entry["accepts"]?.array ?? []).isEmpty
    else { return nil }
    let options = (entry["options"]?.object ?? [:]).compactMap { key, setting -> ToolOption? in
      guard let kind = setting["kind"]?.string, settable.contains(kind),
        setting["rawOnly"]?.bool != true
      else { return nil }
      let label = setting["label"]?.string ?? key
      let choices = setting["options"]?.array?.compactMap(\.string) ?? []
      return ToolOption(key: key, label: label.isEmpty ? key : label, kind: kind, choices: choices)
    }.sorted { byName($0.label, $1.label) }
    return ToolChoice(id: id, name: name, options: options)
  }.sorted { byName($0.name, $1.name) }
}

func byName(_ a: String, _ b: String) -> Bool {
  a.localizedStandardCompare(b) == .orderedAscending
}

/** The options a tool's lines may set, as shown under it in Shortcuts. */
public func optionsHint(_ tool: ToolChoice) -> String {
  tool.options.isEmpty ? "No options" : tool.options.map(\.label).joined(separator: ", ")
}

/** How a name in a line is compared: without case, spaces at the ends, or
 *  a trailing colon or ellipsis. */
func folded(_ text: String) -> String {
  var trimmed = text.trimmingCharacters(in: .whitespaces)
  while let last = trimmed.last, last == ":" || last == "…" { trimmed.removeLast() }
  return trimmed.trimmingCharacters(in: .whitespaces).folding(
    options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
}

/**
 * The values set by `text`, one option to a line, as "Name: Value" (or
 * "Name = Value"). The name is the option's label as Offlane shows it, or
 * its key. Blank lines are skipped. A name the tool doesn't have, a value
 * it can't take, or an option set twice is refused, naming the line.
 */
public func valuesFrom(_ text: String, tool: ToolChoice) throws -> JSON {
  var values = [String: JSON]()
  for raw in text.split(omittingEmptySubsequences: true, whereSeparator: \.isNewline) {
    let line = raw.trimmingCharacters(in: .whitespaces)
    if line.isEmpty { continue }
    guard let split = line.firstIndex(where: { $0 == ":" || $0 == "=" }) else {
      throw ShortcutsError.said("Write each option as “Name: Value”. “\(line)” isn’t.")
    }
    let name = folded(String(line[..<split]))
    let given = line[line.index(after: split)...].trimmingCharacters(in: .whitespaces)
    guard
      let option = tool.options.first(where: { folded($0.label) == name })
        ?? tool.options.first(where: { folded($0.key) == name })
    else {
      throw ShortcutsError.said("\(tool.name) has no option called “\(line[..<split])”.")
    }
    if values[option.key] != nil {
      throw ShortcutsError.said("\(option.label) is set twice.")
    }
    values[option.key] = try value(given, for: option)
  }
  return .object(values)
}

func value(_ given: String, for option: ToolOption) throws -> JSON {
  switch option.kind {
  case "select":
    if let choice = option.choices.first(where: { folded($0) == folded(given) }) {
      return .string(choice)
    }
    let list = option.choices.joined(separator: ", ")
    throw ShortcutsError.said("\(option.label) can be \(list).")
  case "toggle":
    switch folded(given) {
    case "on", "yes", "true": return .bool(true)
    case "off", "no", "false": return .bool(false)
    default: throw ShortcutsError.said("\(option.label) can be On or Off.")
    }
  case "number", "slider", "editor":
    let plain = given.replacingOccurrences(of: ",", with: "")
    guard let number = Double(plain), number.isFinite else {
      throw ShortcutsError.said("\(option.label) must be a number.")
    }
    if number.rounded() == number, abs(number) < 1e15 { return .int(Int(number)) }
    return .double(number)
  default:
    if given.isEmpty { throw ShortcutsError.said("\(option.label) needs a value.") }
    return .string(given)
  }
}
