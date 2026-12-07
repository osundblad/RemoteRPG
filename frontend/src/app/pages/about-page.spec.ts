import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { describe, expect, it } from 'vitest';
import packageJson from '../../../package.json';
import { provideBoardStore } from '../../testing/board-store';
import { routes } from '../app.routes';
import { ARTWORK_CREDIT, AUTHOR, OPEN_SOURCE } from '../ui/about-credits';
import { AboutPage } from './about-page';

function render() {
  TestBed.configureTestingModule({
    providers: [provideRouter([], withHashLocation()), ...provideBoardStore({ me: signal(null) })],
  });
  const fixture = TestBed.createComponent(AboutPage);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('AboutPage', () => {
  it('starts with the links among the support pages, About marked, and the way back home, and ends with it', () => {
    const el = render();
    expect(el.querySelector('main > app-support-nav a[aria-current]')?.textContent).toBe('About');
    expect(el.querySelector('app-support-nav a.back')?.getAttribute('href')).toBe('#/');
    const end = el.querySelector('main > app-support-nav.end:last-child');
    expect(end?.querySelector('nav')).toBeNull();
    expect(end?.querySelector('a.back')?.getAttribute('href')).toBe('#/');
  });

  it('names who made it', () => {
    expect(AUTHOR).toBe('Olle Sundblad');
    expect(render().querySelector('.author')?.textContent).toContain('Made by Olle Sundblad');
  });

  it('links to the source code on GitHub, in a new tab, with its mark, below who made it', () => {
    const el = render();
    const link = el.querySelector<HTMLAnchorElement>('.author + .source a')!;
    expect(link.getAttribute('href')).toBe('https://github.com/osundblad/RemoteRPG');
    expect([link.target, link.rel]).toEqual(['_blank', 'noopener']);
    expect(link.textContent?.trim()).toBe('github.com/osundblad/RemoteRPG');
    expect(link.firstElementChild?.tagName.toLowerCase()).toBe('app-icon');
    expect(link.querySelector('path')?.getAttribute('fill')).toBe('currentColor');
  });

  it('says where the background artwork comes from', () => {
    expect(ARTWORK_CREDIT).toBe('Background artwork generated with OpenAI ChatGPT.');
    expect(render().querySelector('.artwork')?.textContent?.trim()).toBe(ARTWORK_CREDIT);
  });

  it('lists the open-source projects, each a link in a new tab with its licence, and nothing more', () => {
    const el = render();
    const items = [...el.querySelectorAll('.projects li')];
    expect(items).toHaveLength(OPEN_SOURCE.length);
    items.forEach((item, i) => {
      const link = item.querySelector('a')!;
      expect(link.textContent?.trim()).toBe(OPEN_SOURCE[i].name);
      expect(link.getAttribute('href')).toBe(OPEN_SOURCE[i].url);
      expect(link.getAttribute('href')).toMatch(/^https:\/\//);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener');
      expect(item.querySelector('.licence')?.textContent?.trim()).toBe(OPEN_SOURCE[i].licence);
      // Only its name and licence: no description.
      expect(item.children).toHaveLength(2);
    });
    expect(items.map((i) => i.querySelector('a')?.textContent?.trim())).toEqual(
      expect.arrayContaining(['Spring Boot', 'PostgreSQL', 'Angular', 'PixiJS']),
    );
    expect(new Set(OPEN_SOURCE.map((p) => p.name)).size).toBe(OPEN_SOURCE.length);
    // The projects the generator's objects are ported from are credited there.
    expect(el.textContent).not.toContain('EZ-Tree');
    expect(el.querySelector('a[href="#/objects"]')).not.toBeNull();
  });

  it('lists every library the browser app depends on', () => {
    const dependencies = Object.keys(packageJson.dependencies);
    const listed = OPEN_SOURCE.map((p) => `${p.name} ${p.url}`.toLowerCase()).join(' ');
    // A package by the name its project is known by (Angular's packages are all Angular).
    const known: Record<string, string> = {
      '@stomp/stompjs': 'stompjs',
      'pixi.js': 'pixijs',
    };
    for (const dependency of dependencies) {
      const name = dependency.startsWith('@angular/')
        ? 'angular'
        : (known[dependency] ?? dependency);
      expect(listed, dependency).toContain(name.toLowerCase());
    }
  });

  it('is open to everybody, without a guard, and links back to the help', () => {
    const route = routes.find((r) => r.path === 'about');
    expect(route?.loadComponent).toBeDefined();
    expect(route?.canActivate).toBeUndefined();
    expect(render().querySelector('a[href="#/help"]')).not.toBeNull();
  });

  it('links to the terms of use', () => {
    expect(render().querySelector('.terms a')?.getAttribute('href')).toBe('#/terms');
  });
});
