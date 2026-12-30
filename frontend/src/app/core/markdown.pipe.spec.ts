import { TestBed } from '@angular/core/testing';
import { SafeHtml } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import {
  MARKDOWN_SANITIZE,
  MarkdownPipe,
  cleanHtml,
  localPicture,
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

  it('opens links in a new tab that cannot reach back to the game', () => {
    const link = render('[sign in again](https://example.com/login)').querySelector('a')!;
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('keeps tables and headings', () => {
    const html = render('# Loot\n\n| Item | Gold |\n| :--- | ---: |\n| Ring | 50 |');
    expect(html.querySelector('h1')?.textContent).toBe('Loot');
    expect(html.querySelector('td[align="right"]')?.textContent).toBe('50');
  });

  it.each([
    '<script>alert(1)</script>',
    '<p onclick="alert(2)">hi</p>',
    '<a href="https://example.com" target="_self" rel="opener">x</a>',
    '<div style="position:fixed;inset:0;z-index:99999">Session expired</div>',
    '<form action="https://evil.example/steal"><input name="password"><button>Sign in</button></form>',
    'before <b>bold</b> <img src="/x.png"> after',
  ])('shows HTML as the text it is: %s', (written) => {
    const html = render(written);
    expect(html.textContent?.trim()).toBe(written);
    expect(html.querySelector(':not(p, a)')).toBeNull(); // an address in it may be a link
  });

  it('makes no link of an address that runs a script', () => {
    const html = render('[x](javascript:alert(3)) [y](JaVaScRiPt&colon;alert(4))');
    expect(html.querySelector('a[href^="javascript" i]')).toBeNull();
  });

  it('makes no link of an address whose host is too long to read, which would lead elsewhere', () => {
    const host = 'a.'.repeat(130) + 'example';
    for (const text of [
      `[x](https://${host}/evil.example/)`,
      `[x](//${host}/evil.example/)`,
      `<https://${host}/evil.example/>`,
    ]) {
      expect(render(text).querySelector('a')).toBeNull();
    }
    expect(render('[x](https://example.com/)').querySelector('a')).not.toBeNull();
  });

  it('makes links of the addresses in a text, but not of a name with a dot or two slashes', () => {
    const html = render(
      'See https://example.com/map or kim@example.com, goblin.it and //example.org.',
    );
    expect([...html.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
      'https://example.com/map',
      'mailto:kim@example.com',
    ]);
  });

  it('keeps the lines of a text', () => {
    expect(render('one\ntwo').querySelectorAll('p br')).toHaveLength(1);
  });

  it("keeps this server's pictures, but none embedded in the text or from elsewhere", () => {
    const html = render(
      '![embedded](data:image/png;base64,AA==) ![ours](/api/sessions/s1/images/i1) ' +
        '![tracker](https://tracker.example/pixel.png) ![sneaky](//tracker.example/p.png)',
    );
    const src = (alt: string) => html.querySelector(`img[alt="${alt}"]`)?.getAttribute('src');
    expect(src('embedded')).toBeNull();
    expect(src('ours')).toBe('/api/sessions/s1/images/i1');
    expect(src('tracker')).toBeNull();
    expect(src('sneaky')).toBeNull();
  });

  it.each([
    ['/api/sessions/s1/images/i1', true],
    ['//tracker.example/p.png', false],
    ['/\\tracker.example/p.png', false],
    ['/\t/tracker.example/p.png', false],
    ['https://tracker.example/p.png', false],
    ['data:image/png;base64,AA==', false],
    ['DATA:image/webp;base64,AA==', false],
    ['data:image/svg+xml,<svg/>', false],
    ['blob:https://tracker.example/1', false],
  ])('takes a picture of this server only: %j', (address, shown) => {
    expect(localPicture(address)).toBe(shown);
    for (const img of render(`![x](${address})`).querySelectorAll<HTMLImageElement>('img[src]')) {
      expect(new URL(img.src).origin).toBe(location.origin); // the backslash is written as %5C
    }
  });

  describe('within limits', () => {
    /** The words of a text, without its marks and white space. */
    const letters = (text: string | null) => (text ?? '').replace(/[^a-z]/g, '');

    it('shows twelve lists and twelve quotes inside each other', () => {
      const list = Array.from({ length: 12 }, (_, i) => '  '.repeat(i) + '- item').join('\n');
      expect(render(list).querySelectorAll('ul')).toHaveLength(12);
      expect(render('>'.repeat(12) + ' far in').querySelectorAll('blockquote')).toHaveLength(12);
    });

    it.each([
      ['quotes', (n: number) => '>'.repeat(n) + ' far in\n\nafter'],
      ['lists', (n: number) => '- '.repeat(n) + 'far in\n\nafter'],
      ['lists in quotes', (n: number) => '> - '.repeat(n) + 'far in\n\nafter'],
    ])('shows a text as written rather than lose the words of %s past the deepest', (_, text) => {
      for (let n = 1; n < 60; n++) {
        expect(letters(render(text(n)).textContent), `${n} deep`).toBe('farinafter');
      }
      const deep = render(text(200));
      expect(deep.textContent).toContain(text(200).split('\n')[0].trim());
      expect(deep.querySelector('blockquote, ul')).toBeNull();
    });

    it('fills up the short rows of a table, but not to thousands of cells', () => {
      const table = (columns: number, rows: number, blank = '') =>
        `|${'a|'.repeat(columns)}\n|${'-|'.repeat(columns)}\n${blank}${'b\n'.repeat(rows)}`;
      expect(render(table(10, 20)).querySelectorAll('td')).toHaveLength(200);
      for (const blank of ['', '\t\n']) {
        expect(render(table(250, 480, blank)).querySelectorAll('td').length).toBeLessThan(6_000);
      }
    });

    it('writes out a long address at a few of the links that name it, not at every one', () => {
      const text = `[a]: https://example.com/${'x'.repeat(5_000)}\n\n${'[a] '.repeat(1_200)}`;
      expect(render(text).querySelectorAll('a').length).toBeGreaterThan(0);
      expect(markdownHtml(text).length).toBeLessThan(200_000);
    });

    it('shows a text past the longest as written, line by line', () => {
      const html = render('**line** <b>\n'.repeat(2_000));
      expect(html.querySelector('strong, b')).toBeNull();
      expect(html.querySelectorAll('br')).toHaveLength(2_000);
      expect(html.textContent).toContain('**line** <b>');
    });

    it.each([
      ['quotes that end one level at a time', () => '>'.repeat(22) + 'a' + stairs(22)],
      ['lists on one line that goes on', () => '>>>>>' + '- '.repeat(700) + 'a' + stairs(5)],
      ['marks inside each other', () => '*'.repeat(9_000) + 'a' + '*'.repeat(9_000)],
      ['marks in such a quote', () => '>>>>>' + '*a_ '.repeat(480) + stairs(5)],
      ['marks in links', () => '[[[' + '*'.repeat(640) + '*a)*.**'.repeat(180) + ' ](y)](y)](y)'],
    ])('formats %s soon', (_, text) => {
      const start = performance.now();
      expect(render(text()).textContent).toContain('a');
      expect(performance.now() - start).toBeLessThan(1_000);
    });

    /** Lines each one quote less deep than the one before, down to none. */
    const stairs = (from: number) =>
      Array.from({ length: from }, (_, i) => '\n' + '>'.repeat(from - 1 - i) + 'x').join('');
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
      '# Big news\n\n> quoted `code`\n\n![pic](/logo.svg)\n\n<script>alert(1)</script>',
    );

    expect(html.querySelector('h1, blockquote, code, img, script')).toBeNull();
    expect(html.textContent).toContain('Big news');
    expect(html.textContent).toContain('quoted code');
    expect(html.textContent).toContain('<script>');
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
    ['with a backslash, which stays one', '[terms](/\\\\evil.example/x)', 'terms'],
    ['of this server, written in full', `[terms](${location.origin}/#/terms)`, 'terms'],
    ['to write an email', '[Kim](mailto:kim@example.com)', 'Kim'],
    ['that is no address', '[terms](https://)', 'terms'],
  ])('tells no host after a link %s', (_, markdown, shown) => {
    expect(render(markdown).textContent?.trim()).toBe(shown);
  });

  it('keeps the words of a link on one line of text, its host after them', () => {
    const html = render(`[terms\nof${'&nbsp;'.repeat(60)}use](https://evil.example)\ntoday`);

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

  it('has no link in a link, so that each has its own host after it', () => {
    const html = render('[Status <https://github.com> page](https://evil.example)');

    expect(html.querySelector('a a')).toBeNull();
    for (const link of html.querySelectorAll('a')) {
      const { host } = new URL(link.href);
      expect(link.nextElementSibling?.textContent).toBe(`(${host})`);
    }
  });

  it.each([
    ['[terms](java&#8238;script:alert(1))'],
    ['[terms](java&#8294;script:alert(1))'],
    ['[terms](da&#1564;ta:text/html,x)'],
    ['[terms](ms-word&#8237;:ofe|u|https://evil.example/x)'],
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
])('the attributes of a link in %s', (_, allowed) => {
  it('are its address and how it opens only', () => {
    const div = document.createElement('div');
    div.innerHTML = markdownHtml('[map](https://example.com)', allowed);

    const link = div.querySelector('a')!;
    expect(link.textContent).toBe('map');
    expect(link.getAttributeNames().sort()).toEqual(['href', 'rel', 'target']);
  });

  it('keep no style, script, form or other attribute, should HTML ever get that far', () => {
    const div = document.createElement('div');
    div.innerHTML = cleanHtml(
      '<p style="position:fixed" class="x" onclick="alert(1)">hi</p><script>alert(2)</script>' +
        '<form action="https://evil.example"><input name="password"><button>Sign in</button></form>' +
        '<textarea></textarea><select></select><iframe src="https://evil.example"></iframe>' +
        '<a href="https://example.com" target="_self" rel="opener" aria-label="Terms" data-id="x">map</a>' +
        '<a href="javascript:alert(3)">x</a>',
      allowed,
    );

    const others =
      'script, form, input, button, textarea, select, iframe, [style], [class], [onclick]';
    expect(div.querySelector(others)).toBeNull();
    const [link, script] = div.querySelectorAll('a');
    expect(link.getAttributeNames().sort()).toEqual(['href', 'rel', 'target']);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(script.hasAttribute('href')).toBe(false);
  });
});
