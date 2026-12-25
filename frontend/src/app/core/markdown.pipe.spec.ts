import { TestBed } from '@angular/core/testing';
import { SafeHtml } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import {
  MARKDOWN_SANITIZE,
  MarkdownPipe,
  markdownHtml,
  NOTICE_SANITIZE,
  noticeHtml,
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

  it.each([
    ['no words', '[](https://example.com "Read me")'],
    ['only spaces', '[ *&nbsp;* ](https://example.com "Read me")'],
    ['only invisible characters', '[&#8203;&#10240;&#12644;](https://example.com "Read me")'],
    [
      'words that are cleaned away',
      '<a href="https://example.com" title="Read me"><style>x</style></a>',
    ],
    [
      'a picture that is left out',
      '[![](https://example.com/a.png)](https://example.com "Read me")',
    ],
  ])('drops the title of a link with %s, which only a screen reader would tell', (_, markdown) => {
    const link = render(markdown).querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://example.com');
    expect(link.hasAttribute('title')).toBe(false);
  });

  it.each([
    ['words', '[.](https://example.com "Read me")'],
    ['a picture', '[![](/api/map.png)](https://example.com "Read me")'],
    [
      'the words of a picture',
      '[![Map](https://example.com/a.png)](https://example.com "Read me")',
    ],
  ])('keeps the title of a link with %s', (_, markdown) => {
    expect(render(markdown).querySelector('a')!.getAttribute('title')).toBe('Read me');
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
    div.innerHTML = noticeHtml(markdown);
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

  it.each([
    ['another site', '[terms](https://evil.example/eris.se)', 'terms (evil.example)'],
    ['another port', '[terms](https://evil.example:8443/)', 'terms (evil.example:8443)'],
    [
      'a name that looks like ours',
      '[terms](https://eris.se@evil.example/)',
      'terms (evil.example)',
    ],
    ['an address without its scheme', '[terms](//evil.example/x)', 'terms (evil.example)'],
    [
      'one a browser reads the same',
      '<a href="/\\evil.example/x">terms</a>',
      'terms (evil.example)',
    ],
    ['a letter of another script', '[terms](https://er\u0456s.se/)', 'terms (xn--ers-khd.se)'],
    [
      'words that name another host',
      '[https://eris.se](https://evil.example)',
      'https://eris.se (evil.example)',
    ],
    [
      'words that only start like it',
      '[evil.example.org](https://evil.example)',
      'evil.example.org (evil.example)',
    ],
    [
      'an address that is its words',
      'https://evil.example/x',
      'https://evil.example/x (evil.example)',
    ],
    [
      'one right after a link of ours',
      '[eris.se/](/)[evil.example/x](https://evil.example/x)',
      'eris.se/evil.example/x (evil.example)',
    ],
    [
      'words that go on after the host',
      '[evil.example/ https://eris.se](https://evil.example)',
      'evil.example/ https://eris.se (evil.example)',
    ],
    ['no words', 'see [](https://evil.example)', 'see (evil.example)'],
  ])('tells the host of a link to %s', (_, markdown, shown) => {
    expect(render(markdown).textContent?.replace(/\s+/g, ' ').trim()).toBe(shown);
  });

  it('tells the host after the link, turned around by nothing in the words or before them', () => {
    const link = render('&#8238;**[\u202eterms](https://evil.example)** today').querySelector('a')!;

    expect(link.textContent).toBe('terms');
    expect(link.closest('p')?.textContent).toBe('terms (evil.example) today');
    const host = link.nextElementSibling!;
    expect(host.tagName).toBe('BDI');
    expect(host.getAttribute('dir')).toBe('ltr');
    expect(host.textContent).toBe('(evil.example)');
  });

  it.each([
    ['of the app', '[terms](#/terms)', 'terms'],
    ['of this server', '[terms](/terms.html)', 'terms'],
    ['of this server, written in full', `[terms](${location.origin}/#/terms)`, 'terms'],
    ['to write an email', '[Kim](mailto:kim@example.com)', 'Kim'],
    ['that is no address', '[terms](https://)', 'terms'],
  ])('tells no host after a link %s', (_, markdown, shown) => {
    expect(render(markdown).textContent?.trim()).toBe(shown);
  });

  it('keeps the words of a link on one line of text, its host after them', () => {
    const html = render(
      `[terms<br><br>of${'&nbsp;'.repeat(60)}use](https://evil.example)<br>today`,
    );

    expect(html.querySelector('a')?.textContent).toMatch(/^terms +of use$/);
    expect(html.querySelectorAll('br')).toHaveLength(1);
  });

  it.each(['\u115f', '\u1160', '\u2800', '\u3164', '\uffa0'])(
    'fills no lines of a link with a blank that is no white space (%j)',
    (blank) => {
      const link = render(`[terms${blank.repeat(300)}.](https://evil.example)`).querySelector('a')!;
      expect(link.textContent).toBe('terms .');
    },
  );

  it('has no link in a link, however deep, so that each has its own host after it', () => {
    const html = render(
      `<ul><a href="https://evil.example"><table><td>${'<ul>'.repeat(9)}Status page` +
        '<a href="https://github.com">.</a> rest',
    );
    const links = [...html.querySelectorAll('a')].filter((link) => link.textContent?.trim());

    expect(links.map((link) => link.textContent?.trim())).toContain('Status page. rest');
    expect(html.querySelector('a a')).toBeNull();
    for (const link of links) {
      const { host } = new URL(link.href);
      expect(link.nextElementSibling?.textContent).toBe(`(${host})`);
    }
  });

  it('keeps no list or paragraph in a link, whose host would be below it', () => {
    const html = render(
      '<p></p><a href="https://evil.example"><ul><li>eris.se</li><li>*terms*</li><li></li></ul></a>',
    );
    const link = html.querySelector('a')!;

    expect(link.querySelector('p, ul, ol, li')).toBeNull();
    expect(link.textContent?.replace(/\s+/g, ' ').trim()).toBe('eris.se *terms*');
    expect(link.nextElementSibling?.textContent).toBe('(evil.example)');
  });

  it.each([
    ['[terms](java&#8238;script:alert(1))'],
    ['<a href="java&#8294;script:alert(1)">terms</a>'],
    ['<a href="da&#1564;ta:text/html,x">terms</a>'],
    ['<a href="ms-word&#8237;:ofe|u|https://evil.example/x">terms</a>'],
  ])('makes no other address of the one in %s', (markdown) => {
    const href = render(markdown).querySelector('a')!.getAttribute('href') ?? '';
    expect(href).not.toMatch(/^(javascript|data|ms-word):/i);
    expect(href).toBe(
      new DOMParser()
        .parseFromString(markdownHtml(markdown, NOTICE_SANITIZE), 'text/html')
        .querySelector('a')!
        .getAttribute('href') ?? '',
    );
  });

  it('drops the title of a link, which could name another address', () => {
    const link = render('[terms](https://evil.example "https://eris.se")').querySelector('a')!;
    expect(link.hasAttribute('title')).toBe(false);
  });

  it('is read out as its plain words', () => {
    expect(noticeWords('**Restart** at 18:00 &\n[more](https://example.com)\n\n- one\n- two')).toBe(
      'Restart at 18:00 & more (example.com) one two',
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
