import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { describe, expect, it } from 'vitest';
import packageJson from '../../../package.json';
import { routes } from '../app.routes';
import { AboutPage, AUTHOR, IMPORTANT, STANDARD } from './about-page';

function render() {
  TestBed.configureTestingModule({ providers: [provideRouter([], withHashLocation())] });
  const fixture = TestBed.createComponent(AboutPage);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const names = (el: Element) =>
  [...el.querySelectorAll('li > a:not(.source)')].map((a) => a.textContent?.trim());

describe('AboutPage', () => {
  it('names who made it', () => {
    expect(AUTHOR).toBe('Olle Sundblad');
    expect(render().querySelector('.author')?.textContent).toContain('Made by Olle Sundblad');
  });

  it('credits EZ-Tree as built upon, with its licence, apart from what it runs on', () => {
    const el = render();
    const [important, standard] = [...el.querySelectorAll('section')];
    expect(important.querySelector('h2')?.textContent).toBe('Built upon');
    expect(names(important)).toEqual(['EZ-Tree']);
    expect(important.textContent).toContain('MIT, © 2024 Daniel Greenheck');
    // Its GitHub repository, shown as well as linked.
    const source = important.querySelector<HTMLAnchorElement>('a.source')!;
    expect(source.textContent?.trim()).toBe('https://github.com/dgreenheck/ez-tree');
    expect(source.getAttribute('href')).toBe('https://github.com/dgreenheck/ez-tree');
    expect(source.target).toBe('_blank');
    expect(standard.querySelector('a.source')).toBeNull();
    expect(standard.querySelector('h2')?.textContent).toBe('Runs on');
    expect([...standard.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Server',
      'Browser',
      'Hosting',
      'Building and testing',
    ]);
    expect(names(standard)).toEqual(
      expect.arrayContaining(['Spring Boot', 'PostgreSQL', 'Angular', 'PixiJS']),
    );
  });

  it('links to every project, in a new tab, with its licence and what it does here', () => {
    const el = render();
    const links = [...el.querySelectorAll<HTMLAnchorElement>('li > a:not(.source)')];
    const credits = [...IMPORTANT, ...STANDARD.flatMap((g) => g.credits)];
    expect(links).toHaveLength(credits.length);
    for (const link of links) {
      expect(link.getAttribute('href')).toMatch(/^https:\/\//);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener');
    }
    for (const credit of credits) {
      expect(credit.licence.length, credit.name).toBeGreaterThan(0);
      expect(credit.use.length, credit.name).toBeGreaterThan(0);
    }
    expect(new Set(credits.map((c) => c.name)).size).toBe(credits.length);
  });

  it('credits every library the browser app depends on', () => {
    const dependencies = Object.keys(packageJson.dependencies);
    const urls = [...IMPORTANT, ...STANDARD.flatMap((g) => g.credits)]
      .map((c) => `${c.name} ${c.url}`.toLowerCase())
      .join(' ');
    // A package by the name its project is known by (Angular's packages are all Angular).
    const known: Record<string, string> = {
      '@stomp/stompjs': 'stompjs',
      'pixi.js': 'pixijs',
    };
    for (const dependency of dependencies) {
      const name = dependency.startsWith('@angular/')
        ? 'angular'
        : (known[dependency] ?? dependency);
      expect(urls, dependency).toContain(name.toLowerCase());
    }
  });

  it('is open to everybody, without a guard, and links back to the help', () => {
    const route = routes.find((r) => r.path === 'about');
    expect(route?.loadComponent).toBeDefined();
    expect(route?.canActivate).toBeUndefined();
    expect(render().querySelector('a[href="#/help"]')).not.toBeNull();
  });
});
