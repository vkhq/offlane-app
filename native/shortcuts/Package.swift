// swift-tools-version:5.9
// SPDX-License-Identifier: GPL-3.0-or-later
// The plain part of Offlane's extension for Shortcuts: how it finds the
// core, says who it is, hands files over and takes results back. It uses
// Foundation alone, so its tests run on any machine with Swift, a Mac or
// not. The extension itself (Extension/), which needs Apple's App Intents,
// is built from these same files by the Xcode project beside this one.
import PackageDescription

let package = Package(
  name: "OfflaneShortcuts",
  platforms: [.macOS(.v13)],
  products: [.library(name: "ShortcutsKit", targets: ["ShortcutsKit"])],
  targets: [
    .target(name: "ShortcutsKit", path: "Kit"),
    .testTarget(
      name: "ShortcutsKitTests",
      dependencies: ["ShortcutsKit"],
      path: "Tests"
    ),
  ],
  swiftLanguageVersions: [.v5]
)
