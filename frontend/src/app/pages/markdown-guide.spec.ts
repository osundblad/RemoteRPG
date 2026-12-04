import { describe, expect, it } from 'vitest';
import { helpGuide, usageHtml } from './markdown-guide';

/** The HTML as a fragment to look into. */
function parse(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

describe('usageHtml with a link resolver', () => {
  const resolve = (href: string) => (href === 'other.md' ? '#/guide/other' : null);

  it('sends a link to another file where the resolver says, and leaves the ones it does not know as text', () => {
    const doc = parse(usageHtml('See [the other](other.md) and [the readme](README.md).', resolve));
    expect([...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '#/guide/other',
    ]);
    expect(doc.textContent?.trim()).toBe('See the other and the readme.');
  });

  it('never asks it about sections, other sites or email', () => {
    const asked: string[] = [];
    usageHtml('[A](#a), [B](https://example.com), [C](mailto:c@example.com)', (href) => {
      asked.push(href);
      return null;
    });
    expect(asked).toEqual([]);
  });
});

describe('helpGuide', () => {
  it("keeps links to the app's other pages as they are, while sections become the help's", () => {
    const doc = parse(helpGuide('The [guides](#/guide) and [Maps](#maps).\n\n## Maps').html);
    expect([...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '#/guide',
      '#/help#maps',
    ]);
  });

  it('passes its resolver on, for the links of a step-by-step guide', () => {
    const doc = parse(helpGuide('[Maps](../USAGE.md#maps)', () => '#/help#maps').html);
    expect(doc.querySelector('a')?.getAttribute('href')).toBe('#/help#maps');
  });

  it("shows the guides' own pictures, as the help's", () => {
    const doc = parse(
      helpGuide(
        '![A wall](guide/walls.jpg)\n\n![To come](guide/fog.jpg "mock")\n\n![Elsewhere](https://example.com/x.jpg)',
      ).html,
    );
    expect(doc.querySelector('img')?.getAttribute('srcset')).toBe('guide/walls.jpg 2x');
    expect(doc.querySelector('.picture-mock .mock-file')?.textContent).toBe('guide/fog.jpg');
    expect(doc.querySelectorAll('img').length).toBe(1);
  });
});
