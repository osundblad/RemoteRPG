import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { routes } from '../app.routes';
import { headingSlug, HelpPage, usageHtml } from './help-page';

describe('headingSlug', () => {
  it.each([
    ['Playing', 'playing'],
    ['Random tables (GM)', 'random-tables-gm'],
    ['The PC/NPC panel', 'the-pcnpc-panel'],
    ['Controls:', 'controls'],
    ['Föremål & vapen', 'föremål--vapen'],
  ])('makes the id GitHub gives "%s"', (text, slug) => {
    expect(headingSlug(text)).toBe(slug);
  });
});

describe('usageHtml', () => {
  const html = (markdown: string) => {
    const doc = document.createElement('div');
    doc.innerHTML = usageHtml(markdown);
    return doc;
  };

  it('gives the headings ids, a number after repeated ones', () => {
    const doc = html('# Usage\n\n## Maps\n\n### Notes\n\n## Notes');
    expect([...doc.querySelectorAll('h1, h2, h3')].map((h) => h.id)).toEqual([
      'usage',
      'maps',
      'notes',
      'notes-1',
    ]);
  });

  it('keeps links to sections, opens other sites in a new tab and leaves links to source files as text', () => {
    const doc = html(
      '[Maps](#maps), [site](https://example.com) and [README.md](README.md) for setting up.',
    );
    const links = [...doc.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#maps', 'https://example.com']);
    expect(links[1].target).toBe('_blank');
    expect(links[1].rel).toBe('noopener');
    expect(doc.textContent?.trim()).toBe('Maps, site and README.md for setting up.');
  });

  it('keeps email links as they are, in this tab', () => {
    const link = html('Write to [me](mailto:me@example.com).').querySelector('a')!;
    expect(link.getAttribute('href')).toBe('mailto:me@example.com');
    expect(link.hasAttribute('target')).toBe(false);
  });

  it('sanitises as any Markdown is', () => {
    const doc = html('<script>alert(1)</script>\n\n<button>Click</button>\n\n**bold**');
    expect(doc.querySelector('script, button')).toBeNull();
    expect(doc.querySelector('strong')?.textContent).toBe('bold');
  });
});

describe('HelpPage', () => {
  it('shows the user guide, sections first in its contents', () => {
    const fixture = TestBed.createComponent(HelpPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('h1')?.textContent).toBe('RemoteRPG help');
    // It speaks to the people playing, not to someone reading the source.
    expect(root.textContent).not.toContain('This file');
    expect(root.textContent).not.toContain('README.md');
    // Every link of the contents finds its section on the page, named as the section is.
    const contents = [...root.querySelectorAll<HTMLAnchorElement>('.guide a[href^="#"]')].slice(
      0,
      6,
    );
    expect(contents.length).toBe(6);
    for (const link of contents) {
      const section = root.querySelector(link.getAttribute('href')!);
      expect(section?.textContent?.trim()).toBe(link.textContent?.trim());
    }
  });

  it('scrolls to a section instead of following the link as a route', () => {
    const fixture = TestBed.createComponent(HelpPage);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const root = fixture.nativeElement as HTMLElement;
    const link = root.querySelector<HTMLAnchorElement>('a[href="#maps"]')!;
    const scroll = vi.fn();
    root.querySelector<HTMLElement>('#maps')!.scrollIntoView = scroll;

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(scroll).toHaveBeenCalled();
    fixture.nativeElement.remove();
  });

  it('links to the about page', () => {
    const fixture = TestBed.createComponent(HelpPage);
    fixture.detectChanges();
    const link = (fixture.nativeElement as HTMLElement).querySelector('.about a');
    expect(link?.getAttribute('href')).toBe('#/about');
    expect(link?.textContent).toBe('About RemoteRPG');
  });

  it('links to the terms of use', () => {
    const fixture = TestBed.createComponent(HelpPage);
    fixture.detectChanges();
    const link = (fixture.nativeElement as HTMLElement).querySelector('.about a[href="#/terms"]');
    expect(link?.textContent).toBe('Terms of use');
  });

  it('is open to everybody, without a guard', () => {
    const route = routes.find((r) => r.path === 'help');
    expect(route?.loadComponent).toBeDefined();
    expect(route?.canActivate).toBeUndefined();
  });
});
