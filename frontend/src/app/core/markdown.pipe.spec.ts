import { TestBed } from '@angular/core/testing';
import { SafeHtml } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import {
  MARKDOWN_SANITIZE,
  MarkdownPipe,
  markdownHtml,
  NOTICE_SANITIZE,
  noticeWords,
} from './markdown.pipe';

/** The HTML the pipe produces, as the browser would render it. */
function render(markdown: string): HTMLElement {
  const pipe = TestBed.runInInjectionContext(() => new MarkdownPipe());
  const div = document.createElement('div');
  // bypassSecurityTrustHtml wraps the string; unwrap it the way Angular's [innerHTML] binding does.
  div.innerHTML = (
    pipe.transform(markdown) as SafeHtml & { changingThisBreaksApplicationSecurity: string }
  ).changingThisBreaksApplicationSecurity;
  return div;
}

describe('MarkdownPipe', () => {
  it('keeps the documented formatting and links', () => {
    const html = render(
      '**bold** *italic* ~~gone~~\n\n- one\n- two\n\n[map](https://example.com/map "Map")',
    );
    expect(html.querySelector('strong')?.textContent).toBe('bold');
    expect(html.querySelector('em')?.textContent).toBe('italic');
    expect(html.querySelector('del')?.textContent).toBe('gone');
    expect(html.querySelectorAll('li')).toHaveLength(2);
    const link = html.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://example.com/map');
    expect(link.getAttribute('title')).toBe('Map');
  });

  it('opens links in a new tab that cannot reach back to the game', () => {
    const link = render('[sign in again](https://example.com/login)').querySelector('a')!;
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('does not take a target or rel written in the note', () => {
    const link = render(
      '<a href="https://example.com" target="_self" rel="opener">x</a>',
    ).querySelector('a')!;
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('keeps tables and headings', () => {
    const html = render('# Loot\n\n| Item | Gold |\n| :--- | ---: |\n| Ring | 50 |');
    expect(html.querySelector('h1')?.textContent).toBe('Loot');
    expect(html.querySelector('td[align="right"]')?.textContent).toBe('50');
  });

  it('drops scripts and event handlers', () => {
    const html = render(
      '<script>alert(1)</script><p onclick="alert(2)">hi</p><a href="javascript:alert(3)">x</a>',
    );
    expect(html.querySelector('script')).toBeNull();
    expect(html.querySelector('p')?.getAttribute('onclick')).toBeNull();
    expect(html.querySelector('a')?.getAttribute('href')).toBeNull();
  });

  it('drops inline styles, so player text cannot cover the app with a fake dialog', () => {
    const html = render('<div style="position:fixed;inset:0;z-index:99999">Session expired</div>');
    expect(html.querySelector('[style]')).toBeNull();
    expect(html.textContent).toContain('Session expired');
  });

  it('drops forms and their fields', () => {
    const html = render(
      '<form action="https://evil.example/steal"><input name="password"><button>Sign in</button></form>' +
        '<textarea></textarea><select></select>',
    );
    expect(html.querySelector('form, input, button, textarea, select')).toBeNull();
  });

  it("keeps embedded pictures and this server's, but not pictures from elsewhere", () => {
    const html = render(
      '![embedded](data:image/png;base64,AA==) ![ours](/api/sessions/s1/images/i1) ' +
        '![tracker](https://tracker.example/pixel.png) ![sneaky](//tracker.example/p.png)',
    );
    const src = (alt: string) => html.querySelector(`img[alt="${alt}"]`)?.getAttribute('src');
    expect(src('embedded')).toBe('data:image/png;base64,AA==');
    expect(src('ours')).toBe('/api/sessions/s1/images/i1');
    expect(src('tracker')).toBeNull();
    expect(src('sneaky')).toBeNull();
  });
});

describe("an admin's notice", () => {
  const render = (markdown: string) => {
    const div = document.createElement('div');
    div.innerHTML = markdownHtml(markdown, NOTICE_SANITIZE);
    return div;
  };

  it('keeps emphasis, links in a new tab, lists and line breaks', () => {
    const html = render('**Down** at *18:00*\nor so\n\n- one\n- two\n\n[terms](#/terms)');

    expect(html.querySelector('strong')?.textContent).toBe('Down');
    expect(html.querySelector('em')?.textContent).toBe('18:00');
    expect(html.querySelector('p br')).not.toBeNull();
    expect(html.querySelectorAll('li')).toHaveLength(2);
    expect(html.querySelector('a')?.getAttribute('href')).toBe('#/terms');
    expect(html.querySelector('a')?.getAttribute('target')).toBe('_blank');
  });

  it('keeps the words of a heading, a quote and code, but not what they look like, and no picture or script', () => {
    const html = render(
      '# Big news\n\n> quoted `code`\n\n![pic](/logo.svg)\n\n<script>alert(1)</script>' +
        '<a href="javascript:alert(2)">x</a>',
    );

    expect(html.querySelector('h1, blockquote, code, img, script')).toBeNull();
    expect(html.textContent).toContain('Big news');
    expect(html.textContent).toContain('quoted code');
    expect(html.querySelector('a')?.getAttribute('href')).toBeNull();
  });

  it('is read out as its plain words', () => {
    expect(noticeWords('**Restart** at 18:00 &\n[more](https://example.com)\n\n- one\n- two')).toBe(
      'Restart at 18:00 & more one two',
    );
  });
});

describe.each([
  ['descriptions and notes', MARKDOWN_SANITIZE],
  ["an admin's notice", NOTICE_SANITIZE],
])('the attributes kept in %s', (_, allowed) => {
  it('are the listed ones only, so a link is read out as it is shown', () => {
    const div = document.createElement('div');
    div.innerHTML = markdownHtml(
      '<a href="https://example.com" aria-label="Terms of use" aria-hidden="true" data-id="x">map</a>',
      allowed,
    );

    const link = div.querySelector('a')!;
    expect(link.textContent).toBe('map');
    expect(link.getAttributeNames().sort()).toEqual(['href', 'rel', 'target']);
  });
});
