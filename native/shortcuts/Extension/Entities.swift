// SPDX-License-Identifier: GPL-3.0-or-later
// The things actions choose from: the person's recipes and Offlane's tools,
// each asked of the core when Shortcuts shows the list, so they are as
// they are now.
import AppIntents
import Foundation

struct RecipeEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Recipe"
  static var defaultQuery = RecipeQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)")
  }
}

struct RecipeQuery: EntityStringQuery {
  private func all() async throws -> [RecipeEntity] {
    try await askCore { core in
      try readRecipes(try core.call("shortcuts.recipes", .object([:])))
    }.map { RecipeEntity(id: $0.id, name: $0.name) }
  }

  func entities(for identifiers: [String]) async throws -> [RecipeEntity] {
    try await all().filter { identifiers.contains($0.id) }
  }

  func entities(matching string: String) async throws -> [RecipeEntity] {
    try await all().filter { $0.name.localizedStandardContains(string) }
  }

  func suggestedEntities() async throws -> [RecipeEntity] {
    try await all()
  }
}

struct ToolEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Tool"
  static var defaultQuery = ToolQuery()

  let id: String
  let name: String
  /** The options its lines can set, shown under its name. */
  let hint: String

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)", subtitle: "\(hint)")
  }
}

/** The tools, as the core lists them now, with their options. */
func currentTools() async throws -> [ToolChoice] {
  try await askCore { core in
    try readTools(try core.call("catalog.list", .object([:])))
  }
}

struct ToolQuery: EntityStringQuery {
  private func all() async throws -> [ToolEntity] {
    try await currentTools().map { ToolEntity(id: $0.id, name: $0.name, hint: optionsHint($0)) }
  }

  func entities(for identifiers: [String]) async throws -> [ToolEntity] {
    try await all().filter { identifiers.contains($0.id) }
  }

  func entities(matching string: String) async throws -> [ToolEntity] {
    try await all().filter { $0.name.localizedStandardContains(string) }
  }

  func suggestedEntities() async throws -> [ToolEntity] {
    try await all()
  }
}
