/** What changed in each release, newest first, shown in Settings. */
export type Release = { version: string; date: string; changes: string[] };

export const changelog: Release[] = [
  {
    version: '1.1.0',
    date: '2026-12-02',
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
