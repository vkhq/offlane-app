// SPDX-License-Identifier: GPL-3.0-or-later
// Offlane's actions in Shortcuts. Each runs on files it is given and gives
// back what Offlane made; Shortcuts brings the rest (when, how often, and
// what happens next). Files come in as copies, and the person's own are
// never changed.
import AppIntents
import Foundation

struct RunRecipeAction: AppIntent {
  static var title: LocalizedStringResource = "Run Recipe"
  static var description = IntentDescription(
    "Runs one of your Offlane recipes on files, and gives back the files it made.")
  static var openAppWhenRun = false

  @Parameter(title: "Recipe")
  var recipe: RecipeEntity

  @Parameter(title: "Files")
  var files: [IntentFile]

  static var parameterSummary: some ParameterSummary {
    Summary("Run \(\.$recipe) on \(\.$files)")
  }

  func perform() async throws -> some IntentResult & ReturnsValue<[IntentFile]> {
    let result = try await runAction(.recipe(id: recipe.id), files: files, progress: shownProgress(of: self))
    return .result(value: intentFiles(result.files))
  }
}

struct RunToolAction: AppIntent {
  static var title: LocalizedStringResource = "Run Tool"
  static var description = IntentDescription(
    "Runs one of Offlane’s tools on files, and gives back the files it made. Set its options one to a line, such as “Quality: High”.")
  static var openAppWhenRun = false

  @Parameter(title: "Tool")
  var tool: ToolEntity

  @Parameter(title: "Files")
  var files: [IntentFile]

  @Parameter(
    title: "Options",
    description: "One option to a line, as “Name: Value”. Options left out keep the tool’s own settings.")
  var options: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Run \(\.$tool) on \(\.$files)") {
      \.$options
    }
  }

  func perform() async throws -> some IntentResult & ReturnsValue<[IntentFile]> {
    var values = JSON.object([:])
    let lines = options ?? ""
    if !lines.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      guard let chosen = try await currentTools().first(where: { $0.id == tool.id }) else {
        throw ShortcutsError.said("\(tool.name) can’t run on this Mac now.")
      }
      values = try valuesFrom(lines, tool: chosen)
    }
    let result = try await runAction(
      .tool(id: tool.id, values: values), files: files, progress: shownProgress(of: self))
    return .result(value: intentFiles(result.files))
  }
}

struct GetTextFromFileAction: AppIntent {
  static var title: LocalizedStringResource = "Get Text from File"
  static var description = IntentDescription(
    "Reads the text in pictures and PDFs, scanned pages too, and gives it back.")
  static var openAppWhenRun = false

  @Parameter(title: "Files")
  var files: [IntentFile]

  static var parameterSummary: some ParameterSummary {
    Summary("Get text from \(\.$files)")
  }

  func perform() async throws -> some IntentResult & ReturnsValue<String> {
    let result = try await runAction(.text, files: files, progress: shownProgress(of: self))
    return .result(value: result.text ?? "")
  }
}

// How far an action has come is shown from macOS 14 on.
@available(macOS 14.0, *)
extension RunRecipeAction: ProgressReportingIntent {}
@available(macOS 14.0, *)
extension RunToolAction: ProgressReportingIntent {}
@available(macOS 14.0, *)
extension GetTextFromFileAction: ProgressReportingIntent {}
