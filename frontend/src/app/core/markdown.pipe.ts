import { inject, Pipe, PipeTransform } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import DOMPurify, { Config } from 'dompurify';
import { marked } from 'marked';

/**
 * Only the attributes a list names: DOMPurify otherwise keeps every aria- and data- one too, and an aria-label would
 * have a screen reader read out other words than those on the page.
 */
const ONLY_LISTED_ATTR: Config = { ALLOW_ARIA_ATTR: false, ALLOW_DATA_ATTR: false };

/**
 * What markdown may turn into. Descriptions and notes are written by players too, so only plain formatting is kept:
 * no inline styles (which could lay a fake dialog over the whole app) and no forms or buttons. Links stay, as
 * documented, and pictures too, but only embedded ones or this server's (see {@link localPicture}).
 */
export const MARKDOWN_SANITIZE: Config = {
  ALLOWED_TAGS: [
    'p',
    'br',
    'strong',
    'em',
    'del',
    's',
    'code',
    'pre',
    'blockquote',
    'ul',
    'ol',
    'li',
    'a',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
    'img',
  ],
  ALLOWED_ATTR: ['href', 'title', 'align', 'start', 'src', 'alt'],
  ...ONLY_LISTED_ATTR,
};

/**
 * What the Markdown of an admin's notice may turn into: emphasis, links and lists in a few lines. The rest (headings,
 * pictures, tables, code) keeps at most its words, so that a notice stays a notice above what the page is for.
 */
export const NOTICE_SANITIZE: Config = {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'a'],
  ALLOWED_ATTR: ['href', 'title', 'start'],
  ...ONLY_LISTED_ATTR,
};

/**
 * Whether a picture's address is embedded (a data: image) or on this server. A picture from anywhere else would tell
 * its server who is looking at the description, and when.
 */
export function localPicture(src: string): boolean {
  return /^data:image\//i.test(src) || (src.startsWith('/') && !src.startsWith('//'));
}

/**
 * A sanitizer of its own, so the hook below applies to markdown only. Links open in a new tab, without telling the
 * page they open where they came from: one in a player's note must not replace the game (with a fake sign-in page,
 * say), nor reach back to it.
 */
const purify = DOMPurify(window);
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'IMG' && !localPicture(node.getAttribute('src') ?? '')) {
    node.removeAttribute('src');
  }
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** Markdown as HTML cleaned by DOMPurify, keeping only {@link MARKDOWN_SANITIZE}, or what {@code allowed} says. */
export function markdownHtml(
  source: string | null | undefined,
  allowed: Config = MARKDOWN_SANITIZE,
): string {
  const html = marked.parse(source ?? '', { async: false, gfm: true, breaks: true }) as string;
  return purify.sanitize(html, { ...allowed, RETURN_TRUSTED_TYPE: false }) as string;
}

/**
 * Renders markdown to sanitized HTML for binding with [innerHTML]. The output is cleaned by DOMPurify (see
 * {@link markdownHtml}), so it is safe to trust past Angular's own sanitizer (which would otherwise strip some valid
 * formatting).
 */
@Pipe({ name: 'markdown' })
export class MarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(source: string | null | undefined): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(markdownHtml(source));
  }
}

/** Renders an admin's notice, of which less is kept (see {@link NOTICE_SANITIZE}); otherwise as {@link MarkdownPipe}. */
@Pipe({ name: 'noticeMarkdown' })
export class NoticeMarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(source: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(markdownHtml(source, NOTICE_SANITIZE));
  }
}

/** An admin's notice as its plain words, without the formatting: for a screen reader's announcement. */
export function noticeWords(source: string): string {
  // A line, a paragraph and a list's item each end a word
  const html = markdownHtml(source, NOTICE_SANITIZE).replace(/<(?:br|\/p|\/li)>/g, '$& ');
  const page = new DOMParser().parseFromString(html, 'text/html');
  return (page.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}
