/** What changed in each release, newest first, shown in Settings. */
export type Release = { version: string; date: string; changes: string[] };

export const changelog: Release[] = [
  {
    version: '1.11.1',
    date: '2026-12-15',
    changes: [
      'Links into Offlane can give files to Create Archive and Extract Archive, and folders to Create Archive and Batch Rename.',
      'The note beside your email in Settings › Support reads on full lines.',
      'This list of what changed is up to date.',
      'Permission Check no longer asks for Contacts and Speech Recognition, which Offlane doesn’t use.',
      'Offlane’s background part holds less memory, and lets go of what it no longer needs once it is idle.',
      'VoiceOver keeps the row it pressed chosen in the launcher’s actions menu.',
      'A waveform is drawn only under the moments its sound is heard, when the sound starts late or ends before the video.',
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-14',
    changes: [
      'Cut by Words shows a recording as text: delete words or sentences, and save it without them.',
      'Cut Silences takes long pauses, and the “um”s, out of a video or a recording.',
      'Search Recordings finds a moment by what was said and plays from there; it is off until you turn it on in Settings.',
      'Notes from a recorded meeting give a summary, decisions and to-dos, each linked to its moment, all written on this Mac.',
      'Today shows what’s on, what’s due and what you worked on, on one page.',
      'Agenda shows what’s coming up in the launcher and the menu bar, and adds events and reminders quickly.',
      'Projects keep a set of open apps, files and pages, to open or close together.',
      'Break reminders can nudge you now and then; they are off until you turn them on.',
      'The launcher can also open Terminal in a folder, show a site’s certificate, show what your Mac shares and what has installed itself into macOS, find which app takes a shortcut, change a file’s date, and split a large file into parts and join them again.',
      'Convert Images, Resize Images and Rotate Images keep every colour of a PNG, where they cut it to 256 before, so files are larger.',
      'Camera RAW pictures are saved at higher quality, as 16-bit PNG and TIFF or 10-bit HEIC, so files can be very large.',
      'RAW files macOS can’t open get a better reader, which Settings offers as an update to the Media toolkit.',
      'In Sign PDF, Add Watermark and Add Page Numbers the save button stays inside the window, and Organize PDF fills the window again.',
      'Recipes show in the launcher as soon as Offlane opens, where after an update they could be missing until one was changed.',
      'Closing all of Offlane at once, as uninstalling does, is quick and leaves nothing running.',
      'The Back button no longer names a part of macOS.',
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-13',
    changes: [
      'Capture an area, a window, the whole screen or a long page as it scrolls, from the launcher or a hotkey.',
      'A card in the corner copies, saves, marks up or pins what you captured.',
      'Mark Up Image adds arrows, boxes, text and numbered steps, blurs or covers, crops and adds a backdrop, on any picture.',
      'Record Screen records the whole screen, an area or a window, with the Mac’s sound, the microphone and the camera if you like, and a small bar to pause and stop.',
      'Recording the screen needs macOS 15 or later.',
      'Make Easier to Follow shows clicks and shortcuts, makes the pointer bigger and zooms in where you click.',
      'Clicking in the launcher no longer brings Offlane’s window in front of your work.',
      'An Offlane window that macOS closes when memory runs short opens again by itself, where the launcher could stay empty until a restart.',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-13',
    changes: [
      'New in the launcher, to look after your Mac: Background Services, Biggest Folders, Security Check, Software Updates, Intel Apps and What Crashed, each with what you can do about what it finds.',
      'Quick answers: What’s Using This, Is It Down?, Why Did My Mac Wake?, Are These the Same? and Devices Nearby.',
      'And to get on with things: VPN, Back Up Now, Stuck Printer, Servers I Know, Copy My SSH Key, Reset a Permission, Read It Aloud and Screenshot in 5 Seconds.',
      'Top can pause a process or slow it down, as well as end it.',
      'In the Shortcuts app, Offlane can run one of your recipes, run a tool on files, or get the text from a file.',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-13',
    changes: [
      'Recipes keep a set of tool steps to run again on other files, made on the new Recipes page or saved from what you just did.',
      'Run a recipe from the launcher, from Finder’s right-click menu, or on a file in the Top-Edge Tray.',
      'Folder rules run a recipe on each file that arrives in a folder.',
      'Copy Text from Screen reads text, QR codes and barcodes off the screen.',
      'Show as QR Code and Make Wi-Fi QR Code draw a code whole and sharp, for a phone to scan.',
      'Read Aloud reads text in the Mac’s own voices, and can be paused from the menu bar.',
      'Paste in Order pastes what you copied back one by one, or all together.',
      'Reshape Text sorts, joins, numbers or tidies lines, changes case, and more.',
      'Don’t Sleep keeps your Mac awake for a while, until a time, or until something finishes, and Sleep Later sleeps or shuts it down at a time.',
      'Top, Ports, Apps Using the Network and Kill by Name show what runs and what it uses, and end something only when you ask, twice.',
      'What’s Keeping My Mac Awake lists what holds it up, to end by hand.',
      'Fix Something, My Mac Is Slow and Hidden Switches see what is wrong, what helps, and which of macOS’s own settings you can turn on.',
      'Look Up, Checksum and Mac Details answer questions about a site, a file and your Mac, and the launcher answers your IP address, disk space, uptime and battery.',
      'The Activity Board, Disk Tidy and Speed Test open from the launcher.',
      'Compress Video and Compress Images can fit a file under a size.',
      'Copying a picture from Clipboard History works again.',
    ],
  },
  {
    version: '1.7.2',
    date: '2026-12-13',
    changes: ['The launcher opens sooner, with its rows already drawn.'],
  },
  {
    version: '1.7.0',
    date: '2026-12-13',
    changes: [
      'Camera RAW files macOS can’t open are read by a reader that comes with the Media toolkit.',
      'Convert Images can save a RAW file’s own camera preview, a choice shown only for RAW files.',
      'Batch Rename can name photos by the date they were taken, the camera or the lens.',
      'The launcher shows the camera details of a RAW file it holds.',
      'The Media toolkit’s card says what an update adds and how big it is.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-12',
    changes: ['Every image tool takes camera RAW files.'],
  },
  {
    version: '1.5.10',
    date: '2026-12-12',
    changes: [
      'Links show the arrow too, and only what macOS lights up under the pointer does so here.',
    ],
  },
  {
    version: '1.5.9',
    date: '2026-12-12',
    changes: [
      'Buttons and rows show the arrow, as on the rest of the Mac, not a pointing hand.',
    ],
  },
  {
    version: '1.5.8',
    date: '2026-12-12',
    changes: [
      'System Settings panes and options can be pinned to the top of the launcher, or hidden from it.',
    ],
  },
  {
    version: '1.5.7',
    date: '2026-12-12',
    changes: ['Searching System Settings works on macOS 13 and 14.'],
  },
  {
    version: '1.5.6',
    date: '2026-12-12',
    changes: [
      'Your own rows come first in the launcher, then its folders, and apps come before commands and settings named as closely.',
      'Offlane can also be installed from a disk image, by dragging it to Applications.',
    ],
  },
  {
    version: '1.5.5',
    date: '2026-12-12',
    changes: [
      'The best match comes first in the launcher, whatever it is: “dl” finds Downloads first.',
    ],
  },
  {
    version: '1.5.3',
    date: '2026-12-12',
    changes: [
      'The launcher finds Desktop, Documents, Downloads and your other common folders by name.',
      'A launcher row shows a light tint under the pointer.',
      'Reset Ranking leaves the launcher’s list where it was.',
    ],
  },
  {
    version: '1.5.2',
    date: '2026-12-12',
    changes: [
      'A click chooses a launcher row and a double click runs it; resting the pointer on a row no longer chooses it.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-12',
    changes: [
      'The launcher says “Preparing Offlane…” while it first lists your files.',
      'Settings › Launcher has a File Search section, showing how Offlane’s list of your files stands.',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-11',
    changes: [
      'A System Settings option opens at the spot its label names, and the Firewall and the screen saver are found where macOS keeps them.',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-11',
    changes: [
      'Search in Files finds files by name in Offlane’s own list of your files, made in the background, and the launcher’s other answers no longer wait for it.',
      'The first time you open the files view, the launcher asks whether Offlane may list your files.',
      'The launcher finds options inside System Settings by their words, not only its panes.',
      'Offlane no longer asks for your Desktop, Documents or Downloads folder as it starts.',
    ],
  },
  {
    version: '1.3.8',
    date: '2026-12-11',
    changes: [
      'The calculator shows its answer as a card, and converts money, as in “100 usd to eur”.',
    ],
  },
  {
    version: '1.3.7',
    date: '2026-12-11',
    changes: [
      'Offlane no longer has macOS offer to reopen its windows, which could keep it from starting after an update.',
    ],
  },
  {
    version: '1.3.2',
    date: '2026-12-10',
    changes: [
      'Files opened with Offlane from Finder or the Dock show in the Native launcher.',
    ],
  },
  {
    version: '1.3.1',
    date: '2026-12-10',
    changes: ['Snippets paste from the Native launcher, not only copy.'],
  },
  {
    version: '1.3.0',
    date: '2026-12-09',
    changes: [
      'Quit Offlane, in the app menu and the menu bar icon’s menu, ends all of Offlane, the launcher too, and asks first while work is under way.',
      'Pressing ⌘Q closes Offlane’s windows and leaves the launcher running.',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-12-09',
    changes: [
      'Permission Check shows how far it has got, gives each request 30 seconds, and says plainly what came of it.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-09',
    changes: [
      'Permission Check, in the launcher, asks for each permission in turn and saves a report of what macOS answered, shown in Permission Check Results.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-09',
    changes: [
      'The PDF tools work: Organize PDF, Delete Pages, Extract Pages, Split PDF, Merge PDFs, Compress PDF, PDF to Images, Images to PDF, Add Password, Remove Password and Sign PDF.',
      'Also new: Add Page Numbers, Add Watermark, Crop Pages, and Remove PDF Metadata, which shows what a PDF says about itself before taking it out.',
      'Redact PDF takes words, pictures and drawings out of a PDF for good: mark them by hand or find every email address, phone number or card number, see the result first, and every save is checked.',
      'A PDF’s pages stay in view as you work on them: drag them into order, turn, copy and remove them, and undo any step.',
      'Merge PDFs joins whole files or mixes their pages, and keeps their links, bookmarks and form fields.',
      'Split PDF cuts where you click, or by every few pages, bookmarks or size.',
      'Compress PDF shows a page before and after, can aim for a size, and never saves a bigger file.',
      'Sign PDF places your signature, text, dates and ticks, and fills in forms. Signatures can be kept on this Mac, encrypted.',
      'Add Password locks a PDF with AES-256, then checks that it asks for the password.',
      'Drag pages out of a PDF tool, or copy them with ⌘C, as a PDF of their own.',
      'Every save is a new file: the PDF you opened is never changed, and nothing leaves this Mac.',
      'Nine more tools work: Replace Audio, Burn In Subtitles, Record Audio, Batch Rename, Remove Background, Extract Text, Transcribe, Translate and Summarize.',
      'Remove Background, Extract Text, Transcribe, Translate and Summarize use macOS’s own engines, so nothing leaves this Mac. Where a Mac can’t run one, it says why and what to do.',
      'Transcribe turns speech into text, SRT or VTT. Click a line’s time to hear it from there.',
      'Burn In Subtitles draws subtitles onto a video, from a file or from what is said in it.',
      'Record Audio records the microphone, the Mac’s own sound or both, can pause, and offers back a recording that wasn’t saved.',
      'Batch Rename shows every new name before renaming, says what stands in the way, and can undo.',
      'Replace Audio swaps a video’s sound for another file, looped or padded to fit, or mixed under the original.',
      'Extract Text reads pictures and scanned PDFs, and can save a searchable copy of a scanned PDF.',
      'Translate keeps subtitles’ times; Summarize gives a short, medium or detailed summary, as a paragraph or bullet points.',
      'A text result shows the text itself, with Copy, and leads on: a recording to Transcribe, a transcript to Translate, Summarize or Burn In Subtitles.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-10-22',
    changes: [
      'Download Video saves videos and audio from YouTube and about 1800 other sites.',
      'Downloads show progress, and can be paused, resumed, retried and canceled.',
      'Install the full FFmpeg from Settings to get every codec, including x264 and x265.',
      'New Settings page; open it any time with ⌘, (Ctrl+, on Windows and Linux).',
    ],
  },
];
