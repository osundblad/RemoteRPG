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
 * pictures, tables, code) keeps at most its words, so that a notice stays a notice above what the page is for. A link
 * has no title, whose words could say another address than where it leads (see {@link noticeHtml}).
 */
export const NOTICE_SANITIZE: Config = {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'a'],
  ALLOWED_ATTR: ['href', 'start'],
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

/** A character that shows: no white space, control or invisible character, nor a blank letter of another script. */
const SHOWS = /[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;

/** Whether a link shows anything: words, or a picture (its words, when the picture itself was left out). */
function showsSomething(link: Element): boolean {
  return (
    SHOWS.test(link.textContent ?? '') || !!link.querySelector('img[src], img[alt]:not([alt=""])')
  );
}

/** Markdown as HTML cleaned by DOMPurify, keeping only {@link MARKDOWN_SANITIZE}, or what {@code allowed} says. */
export function markdownHtml(
  source: string | null | undefined,
  allowed: Config = MARKDOWN_SANITIZE,
): string {
  const html = marked.parse(source ?? '', { async: false, gfm: true, breaks: true }) as string;
  const page = document.createElement('template');
  page.content.append(purify.sanitize(html, { ...allowed, RETURN_DOM_FRAGMENT: true }) ?? '');
  // A link that shows nothing would have a screen reader read out its title, which nobody else sees. Once all is
  // cleaned, as what a link holds is cleaned after the link itself
  page.content.querySelectorAll('a[title]').forEach((link) => {
    if (!showsSomething(link)) {
      link.removeAttribute('title');
    }
  });
  return page.innerHTML;
}

/** The characters that set the direction of the text after them, and could have an address read backwards. */
const DIRECTION = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** What takes room but shows nothing: white space, no-break spaces too, and the letters of other scripts that are blank. */
const BLANKS = /[\s\u115f\u1160\u2800\u3164\uffa0]+/g;

/**
 * An admin's notice as HTML (see {@link NOTICE_SANITIZE}), with the host after each link that leaves this server:
 * everybody reads a notice, and a link's words may say anything. It is told as the browser reads the address, the
 * one it would open, and isolated from the direction of the text around it. A link whose words are an address has it
 * too: what stands before the link could make them the end of another. A link's words stay on one line of text, so
 * that its host is not lines below them. What is changed here is only the words: an address stays as DOMPurify let it
 * through, since one with a character less may be one it would have refused.
 */
export function noticeHtml(source: string): string {
  const page = document.createElement('template');
  page.innerHTML = markdownHtml(source, NOTICE_SANITIZE);
  const words = document.createTreeWalker(page.content, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const text = words.currentNode as Text;
    text.data = text.data.replace(DIRECTION, '');
    if (text.parentElement?.closest('a')) {
      text.data = text.data.replace(BLANKS, ' '); // which would fill lines
    }
  }
  // A link deep in another, which the parser leaves there, would come between the outer one and its host
  page.content.querySelectorAll('a a').forEach((inner) => inner.replaceWith(...inner.childNodes));
  page.content.querySelectorAll('a[href]').forEach((link) => {
    const host = hostElsewhere(link.getAttribute('href')!);
    if (host) {
      link.querySelectorAll('br, p, ul, ol, li').forEach((line) => {
        line.replaceWith(' ', ...line.childNodes, ' ');
      });
      const shown = document.createElement('bdi');
      shown.dir = 'ltr';
      shown.textContent = `(${host})`;
      link.after(' ', shown);
    }
  });
  return page.innerHTML;
}

/** The host a link leads to, or null when it is the one this page is on, or none (an email address, say). */
function hostElsewhere(href: string): string | null {
  try {
    const { host } = new URL(href, document.baseURI);
    return host && host !== location.host ? host : null;
  } catch {
    return null; // no address, so the link opens nothing
  }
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

/** Renders an admin's notice (see {@link noticeHtml}); otherwise as {@link MarkdownPipe}. */
@Pipe({ name: 'noticeMarkdown' })
export class NoticeMarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(source: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(noticeHtml(source));
  }
}

/** An admin's notice as its plain words, without the formatting: for a screen reader's announcement. */
export function noticeWords(source: string): string {
  // A line, a paragraph and a list's item each end a word
  const html = noticeHtml(source).replace(/<(?:br|\/p|\/li)>/g, '$& ');
  const page = new DOMParser().parseFromString(html, 'text/html');
  return (page.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}
