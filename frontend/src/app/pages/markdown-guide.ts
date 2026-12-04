import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { MARKDOWN_SANITIZE } from '../core/markdown.pipe';

/**
 * The id a heading gets, as GitHub makes them, so the guide's own links (`#random-tables-gm`) find their sections:
 * lower case, without punctuation, with a hyphen for each space.
 */
export function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/**
 * Where a link to another file of the source leads in the app (`../USAGE.md#maps` to `#/help#maps`), or null for one
 * the app does not show, which is left as plain text.
 */
export type LinkResolver = (href: string) => string | null;

/**
 * The guide (or the terms of use, or a step-by-step guide) as HTML: sanitised as any Markdown is, its headings given
 * ids for the links between sections, links to other files of the source left as plain text unless {@link resolveLink}
 * knows where they lead in the app, links to other sites opened in a new tab, and email links kept as they are.
 */
export function usageHtml(markdown: string, resolveLink?: LinkResolver): string {
  const html = marked.parse(markdown, { async: false, gfm: true }) as string;
  const clean = DOMPurify.sanitize(html, { ...MARKDOWN_SANITIZE, RETURN_TRUSTED_TYPE: false });
  const doc = document.createElement('template');
  doc.innerHTML = clean as string;
  const used = new Map<string, number>();
  doc.content.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    const slug = headingSlug(heading.textContent ?? '');
    const count = used.get(slug) ?? 0;
    used.set(slug, count + 1);
    heading.id = count ? `${slug}-${count}` : slug;
  });
  doc.content.querySelectorAll('a[href]').forEach((link) => {
    const href = link.getAttribute('href')!;
    if (/^https?:\/\//i.test(href)) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener');
    } else if (!href.startsWith('#') && !/^mailto:/i.test(href)) {
      const resolved = resolveLink?.(href) ?? null;
      if (resolved) {
        link.setAttribute('href', resolved);
      } else {
        link.replaceWith(...Array.from(link.childNodes));
      }
    }
  });
  return doc.innerHTML;
}

/** Who a section of the guide is for, when not everybody: its heading ends in "(GM)" or "(admin)". */
export type SectionTag = 'GM' | 'admin';

/** A section of the guide in its contents: a part (h2) or a section of one (h3). */
export interface OutlineEntry {
  id: string;
  /** The heading without its tag. */
  label: string;
  level: 2 | 3;
  tag: SectionTag | null;
}

/** The guide as the help page shows it: its HTML, and its contents. */
export interface HelpGuide {
  html: string;
  outline: OutlineEntry[];
}

/** The address of a section of the guide: the help page's route, the section's id after it. */
export function sectionHref(id: string): string {
  return `#/help#${id}`;
}

/** "(GM)" or "(admin)" at the end of a heading. */
const TAG = /\s*\((GM|admin)\)\s*$/;
/**
 * A picture of the help or of a step-by-step guide, served from the app's own folders for them (frontend/public/help
 * and frontend/public/guide). Pictures there are taken at twice the screen's size (a screenshot with a device scale
 * factor of 2), so they show at the app's own size, sharp.
 */
const PICTURE = /^(help|guide)\/[a-z0-9-]+\.(png|jpe?g|webp)$/;
/**
 * The words of a picture's title that say how it shows: "mock" for one still to come (`![what it shows](help/name.png
 * "mock")`), a box saying what it will show; "small" for one beside the text it belongs to, floating to the right.
 */
const MOCK = 'mock';
const SMALL = 'small';

/**
 * The user guide for the help page (or a step-by-step guide), made from {@link usageHtml}'s HTML (so every anchor
 * stays as GitHub makes it):
 * - its h2 and h3 headings make the contents, their "(GM)" or "(admin)" a small tag, in the heading as well;
 * - links between its sections become addresses of the help page's own (`#/help#maps`), which can be shared; links to
 *   the app's other pages (`#/guide`) stay as they are, and links to other files of the source go where
 *   {@link resolveLink} says;
 * - a picture marked "mock" becomes a box saying what it will show and which file it waits for; one of the help's or
 *   the guides' folder shows lazily; any other picture is left out (nothing is fetched from elsewhere). One marked
 *   "small" sits beside the paragraph or list item it starts.
 */
export function helpGuide(markdown: string, resolveLink?: LinkResolver): HelpGuide {
  const doc = document.createElement('template');
  doc.innerHTML = usageHtml(markdown, resolveLink);
  const outline: OutlineEntry[] = [];
  doc.content.querySelectorAll('h2, h3').forEach((heading) => {
    const text = heading.textContent?.trim() ?? '';
    const tag = (TAG.exec(text)?.[1] as SectionTag | undefined) ?? null;
    const label = text.replace(TAG, '').replace(/:$/, ''); // "Controls:" is a heading over a table
    if (tag) {
      const badge = document.createElement('span');
      badge.className = `tag ${tag.toLowerCase()}`;
      badge.textContent = tag;
      heading.replaceChildren(`${label} `, badge);
    }
    outline.push({ id: heading.id, label, level: heading.tagName === 'H2' ? 2 : 3, tag });
  });
  doc.content.querySelectorAll('a[href^="#"]').forEach((link) => {
    const href = link.getAttribute('href')!;
    if (!href.startsWith('#/')) {
      link.setAttribute('href', sectionHref(href.slice(1)));
    }
  });
  doc.content.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    const words = (img.getAttribute('title') ?? '').split(/\s+/);
    const small = words.includes(SMALL);
    // A paragraph of the picture alone gives way to it; one in a text (a small one beside it) stays put.
    const paragraph = img.parentElement?.tagName === 'P' ? img.parentElement : null;
    const alone =
      paragraph?.textContent?.trim() === '' && paragraph.querySelectorAll('img').length === 1;
    const place = alone ? paragraph! : img;
    if (!PICTURE.test(src)) {
      place.remove();
    } else if (words.includes(MOCK)) {
      place.replaceWith(mockPicture(img.getAttribute('alt') ?? '', src, small));
    } else {
      img.classList.toggle(SMALL, small);
      img.removeAttribute('title');
      // Only as twice the size: with src too, a screen of ordinary density would take src as the picture at its size.
      img.setAttribute('srcset', `${src} 2x`);
      img.removeAttribute('src');
      img.setAttribute('loading', 'lazy');
    }
  });
  return { html: doc.innerHTML, outline };
}

/**
 * A picture still to come: what it will show, and the file it waits for. Made of spans, so it may stand in a paragraph
 * (a small picture beside its text) as well as for one.
 */
function mockPicture(shows: string, file: string, small: boolean): HTMLElement {
  const box = document.createElement('span');
  box.className = small ? 'picture-mock small' : 'picture-mock';
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `Picture to come: ${shows}`);
  const parts: [string, string][] = [
    ['mock-label', 'Picture to come'],
    ['mock-shows', shows],
    ['mock-file', file],
  ];
  for (const [className, text] of parts) {
    const part = document.createElement('span');
    part.className = className;
    part.textContent = text;
    box.append(part);
  }
  return box;
}
