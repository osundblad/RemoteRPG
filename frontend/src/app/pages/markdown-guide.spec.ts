import { describe, expect, it } from 'vitest';
import sizes from './help-picture-sizes.json';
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

  it('gives a picture its size, half its own pixels, so that it takes its room before it is loaded', () => {
    const doc = parse(helpGuide('![Tabs](help/map-tabs.jpg "small")\n\n![New](help/new.jpg)').html);
    const [tabs, unknown] = doc.querySelectorAll('img');
    const [width, height] = sizes['help/map-tabs.jpg'];
    expect(tabs.getAttribute('width')).toBe(String(width / 2));
    expect(tabs.getAttribute('height')).toBe(String(height / 2));
    expect(unknown.hasAttribute('width')).toBe(false);
    expect(unknown.hasAttribute('height')).toBe(false);
  });

  describe('a step ending in a slim picture', () => {
    const step = (picture: string) =>
      parse(helpGuide(`1. **Look.** It sits on the board.\n\n   ${picture}\n`).html).querySelector(
        'li',
      )!;

    it('is a row of its text and then its picture, beside the text', () => {
      const item = step('![The card](help/getting-started.jpg "slim")');
      const row = item.querySelector(':scope > .beside')!;
      expect([...row.children].map((c) => c.className)).toEqual(['beside-text', 'beside-picture']);
      expect(row.querySelector('.beside-text')?.textContent?.trim()).toBe(
        'Look. It sits on the board.',
      );
      const img = row.querySelector('.beside-picture > img')!;
      expect(img.getAttribute('srcset')).toBe('help/getting-started.jpg 2x');
      expect(img.classList.contains('slim')).toBe(true);
      expect(img.hasAttribute('title')).toBe(false);
      expect(item.querySelectorAll('p').length).toBe(2);
    });

    it('leaves a wide picture under its text, and a small one and one still to come as they are', () => {
      for (const picture of [
        '![The board](help/board.jpg)',
        '![The card](help/card.jpg "small")',
        '![The card](help/card.jpg "mock slim")',
      ]) {
        expect(step(picture).querySelector('.beside'), picture).toBeNull();
      }
    });

    it('leaves one with text after it, one that is all its item says, and one outside a list', () => {
      for (const markdown of [
        '1. Look.\n\n   ![The card](help/card.jpg "slim")\n\n   Then close it.\n',
        '- ![The card](help/card.jpg "slim")',
        'Look.\n\n![The card](help/card.jpg "slim")',
      ]) {
        const doc = parse(helpGuide(markdown).html);
        expect(doc.querySelector('.beside'), markdown).toBeNull();
        expect(doc.querySelector('img')?.getAttribute('srcset'), markdown).toBe('help/card.jpg 2x');
      }
    });
  });

  describe("the app's icons in the text", () => {
    it("shows a tool's icon in a box before its name, hidden from screen readers that read the name after it", () => {
      const doc = parse(helpGuide('- ![](icon/draw) **Draw** draws freehand.').html);
      const item = doc.querySelector('li')!;
      const box = item.firstElementChild!;
      expect(box.className).toBe('tool-icon');
      expect(box.getAttribute('aria-hidden')).toBe('true');
      expect(box.querySelector('svg path')).not.toBeNull();
      expect(item.textContent?.trim()).toBe('Draw draws freehand.');
      expect(doc.querySelector('img')).toBeNull();
    });

    it('names an icon with words for screen readers and on hover', () => {
      const doc = parse(helpGuide('Press ![Fit view](icon/fit-view) to see it all.').html);
      const box = doc.querySelector('.tool-icon')!;
      expect(box.getAttribute('role')).toBe('img');
      expect(box.getAttribute('aria-label')).toBe('Fit view');
      expect(box.getAttribute('title')).toBe('Fit view');
      expect(box.hasAttribute('aria-hidden')).toBe(false);
    });

    it('leaves out an icon the app does not have, and pictures of other folders named so', () => {
      const doc = parse(
        helpGuide('![](icon/no-such-icon) ![](icon/draw.png) ![](icons/draw) Text.').html,
      );
      expect(doc.querySelector('.tool-icon')).toBeNull();
      expect(doc.querySelector('img')).toBeNull();
      expect(doc.textContent?.trim()).toBe('Text.');
    });
  });
});
