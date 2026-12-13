// SPDX-License-Identifier: GPL-3.0-or-later
// Why Offlane asks for what macOS guards, as the app's Info.plist says it
// (see forge.config.mts). macOS shows these words when it asks the person
// the first time, and ends the process that asks for something with no
// reason at once. The Mac helper runs as part of the app and is asked for
// by it, so these are the helper's reasons too: a test checks that every
// one the core's helper can ask for is here.
//
// Data only, read while packaging and by the tests, never in the app.

/** Why Offlane looks in the folders and drives macOS guards. The file index
 *  reads them only once the person has chosen Search in Files and allowed
 *  it (and never with Full Disk Access given, which needs no asking); Disk
 *  Tidy and Screenshot Finder only when they are used. The index walks
 *  from a process of its own, an Electron helper, so the helpers carry the
 *  same reasons: macOS then names Offlane, with these words, whichever of
 *  them asks. */
export const FOLDER_REASONS = {
  NSDesktopFolderUsageDescription:
    'Offlane lists the files on your Desktop once you choose Search in Files, so you can find them by name, and looks there for screenshots and for what Disk Tidy could clear.',
  NSDocumentsFolderUsageDescription:
    'Offlane lists the files in your Documents folder once you choose Search in Files, so you can find them by name, and looks there for what Disk Tidy could clear.',
  NSDownloadsFolderUsageDescription:
    'Offlane lists the files in your Downloads folder once you choose Search in Files, so you can find them by name, and looks there for what Disk Tidy could clear.',
  NSRemovableVolumesUsageDescription:
    'Offlane looks on drives you connect only when you add them to the folders File Search lists.',
  NSNetworkVolumesUsageDescription:
    'Offlane looks on network drives only when you add them to the folders File Search lists.',
} as const;

const CALENDARS =
  'Offlane shows your upcoming events in the launcher and the menu bar, tells you before one starts so you can join its call, and adds the events you create from the launcher to your calendar.';

const REMINDERS =
  'Offlane shows the reminders due today, ticks them off or moves them to tomorrow when you ask, and adds the reminders you type in Quick Add to the list you name.';

const LOCATION =
  'Offlane uses your location as the starting point when you ask the calculator for a travel time from where you are.';

/**
 * macOS asks the person before Record Audio can use the microphone, and
 * before the launcher can ask Finder what is selected, ask a browser which
 * page it shows, read and reopen a browser's tabs as a session is shelved
 * and restored, or have System Events restart the Mac, say, showing these
 * reasons; without one the app can't ask at all. The same goes for the
 * camera, calendars, reminders, contacts, location and speech recognition,
 * which the launcher's features ask for the first time they need them.
 */
export const PRIVACY_REASONS = {
  NSMicrophoneUsageDescription:
    'Offlane records from your microphone when you use Record Audio, or when you choose Microphone as you record your screen.',
  // Recording the Mac's own sound (Record Audio's System Audio and Both),
  // where macOS asks for it as audio capture.
  NSAudioCaptureUsageDescription:
    'Offlane records the sound your Mac plays when you choose System Audio in Record Audio, or The Mac’s Sound as you record your screen.',
  NSAppleEventsUsageDescription:
    'Offlane asks Finder which files you have selected, so the launcher can open them in a tool, asks your browser which page it shows, for quicklinks and snippets that use it, reads your browser’s open tabs when you shelve your session and opens them again when you restore it, and runs the system commands you pick in the launcher, such as Empty Trash, Toggle Dark Mode and Restart.',
  NSCameraUsageDescription:
    'Offlane shows a preview from your camera when you use Camera Check, and puts you in a corner of a screen recording when you choose Camera as you record your screen.',
  // Full access, as macOS 14 asks for it: reading events needs it, and so
  // does adding one. macOS 13 reads only the older key, so both say the
  // same thing.
  NSCalendarsFullAccessUsageDescription: CALENDARS,
  NSCalendarsUsageDescription: CALENDARS,
  // Today's reminders and Quick Add's, likewise: full access from macOS 14, the older
  // key before it.
  NSRemindersFullAccessUsageDescription: REMINDERS,
  NSRemindersUsageDescription: REMINDERS,
  NSContactsUsageDescription:
    'Offlane finds people in your contacts when you search for them in the launcher, so you can copy their details, email, call or message them, and adds the contacts you create.',
  // The older key is still read by some macOS versions, so both say the
  // same thing.
  NSLocationUsageDescription: LOCATION,
  NSLocationWhenInUseUsageDescription: LOCATION,
  NSSpeechRecognitionUsageDescription:
    'Offlane turns what you say into text when you use Speak to Type.',
  // Bluetooth Asleep turns Bluetooth off while the Mac sleeps: macOS lets
  // an app use Bluetooth only once it has asked, with this reason.
  NSBluetoothAlwaysUsageDescription:
    'Offlane turns Bluetooth off while your Mac sleeps and back on when it wakes, when you turn on Bluetooth Asleep.',
  ...FOLDER_REASONS,
} as const;
