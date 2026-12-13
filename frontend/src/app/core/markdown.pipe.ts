import { inject, Pipe, PipeTransform } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import DOMPurify, { Config } from 'dompurify';
import { marked } from 'marked';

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
};

/**
 * Whether a picture's address is embedded (a data: image) or on this server. A picture from anywhere else would tell
 * its server who is looking at the description, and when.
 */
export function localPicture(src: string): boolean {
  return /^data:image\//i.test(src) || (src.startsWith('/') && !src.startsWith('//'));
}

/**
 * A sanitiser of its own, so the hook below applies to markdown only. Links open in a new tab, without telling the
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

/** Markdown as HTML cleaned by DOMPurify, keeping only {@link MARKDOWN_SANITIZE}. */
export function markdownHtml(source: string | null | undefined): string {
  const html = marked.parse(source ?? '', { async: false, gfm: true, breaks: true }) as string;
  return purify.sanitize(html, { ...MARKDOWN_SANITIZE, RETURN_TRUSTED_TYPE: false }) as string;
}

/**
 * Renders markdown to sanitised HTML for binding with [innerHTML]. The output is cleaned by DOMPurify (see
 * {@link markdownHtml}), so it is safe to trust past Angular's own sanitiser (which would otherwise strip some valid
 * formatting).
 */
@Pipe({ name: 'markdown' })
export class MarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(source: string | null | undefined): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(markdownHtml(source));
  }
}
