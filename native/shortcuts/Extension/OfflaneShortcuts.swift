// SPDX-License-Identifier: GPL-3.0-or-later
// Offlane's extension for Shortcuts: an App Intents extension inside the
// app, at Contents/Extensions/Offlane Shortcuts.appex. macOS finds its
// actions there and runs it, sandboxed, when a shortcut uses one. All it
// does is hand files to Offlane's core and take the results back; the
// plain part of that is in Kit/, tested on its own.
import AppIntents
import ExtensionFoundation

@main
struct OfflaneShortcutsExtension: AppIntentsExtension {}
