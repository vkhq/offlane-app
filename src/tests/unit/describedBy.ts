// What a screen reader hears as the description of the first element of
// `markup` that matches `opening` (its opening tag): the words of the
// elements its aria-describedby names, in order, as a browser joins them.
// For tests that render to static markup.

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const words = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .trim();

export function describedBy(markup: string, opening: RegExp): string | null {
  const tag = opening.exec(markup)?.[0];
  const ids = tag && /aria-describedby="([^"]*)"/.exec(tag)?.[1];
  if (!ids) return null;
  return ids
    .split(' ')
    .map((id) => {
      const element = new RegExp(
        `<(\\w+)[^>]*\\bid="${escaped(id)}"[^>]*>([\\s\\S]*?)</\\1>`,
      ).exec(markup);
      return element ? words(element[2]) : '';
    })
    .join(' ');
}
