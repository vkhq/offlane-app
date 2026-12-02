// Extract Text saving Markdown with its lines joined: the larger title
// becomes a heading, and each column's lines become paragraphs.

import { ExtractTextStory } from './extract-text';

export default function ExtractTextMarkdown() {
  return <ExtractTextStory markdown />;
}
