import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import terms from '../../../../TERMS.md' with { loader: 'text' };
import { provideBoardStore } from '../../testing/board-store';
import { routes } from '../app.routes';
import { TermsPage } from './terms-page';

function render(): HTMLElement {
  TestBed.configureTestingModule({ providers: provideBoardStore({ me: signal(null) }) });
  const fixture = TestBed.createComponent(TermsPage);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('TermsPage', () => {
  it('starts with the links among the support pages, Terms marked, and the way back home, and ends with it', () => {
    const el = render();
    expect(el.querySelector('main > app-support-nav a[aria-current]')?.textContent).toBe(
      'Terms & privacy',
    );
    expect(el.querySelector('app-support-nav a.back')?.getAttribute('href')).toBe('#/');
    const end = el.querySelector('main > app-support-nav.end:last-child');
    expect(end?.querySelector('nav')).toBeNull();
    expect(end?.querySelector('a.back')?.getAttribute('href')).toBe('#/');
  });

  it('shows the terms of use with the date they last changed', () => {
    const el = render();
    expect(el.querySelector('h1')?.textContent).toBe('Terms of use');
    expect(el.querySelector('.guide em')?.textContent).toMatch(
      /^Last updated: \d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/,
    );
  });

  it('numbers its sections in order, so "see section 5" finds its place', () => {
    const headings = [...render().querySelectorAll('h2')].map((h) => h.textContent ?? '');
    expect(headings.length).toBeGreaterThan(5);
    headings.forEach((heading, i) => expect(heading).toMatch(new RegExp(`^${i + 1}\\. `)));
    for (const [, number] of terms.matchAll(/section (\d+)/g)) {
      expect(Number(number), `section ${number}`).toBeLessThanOrEqual(headings.length);
    }
  });

  it('gives a contact address as an email link, and links to the about page in the app', () => {
    const el = render();
    const mail = el.querySelector<HTMLAnchorElement>('a[href^="mailto:"]');
    expect(mail?.getAttribute('href')).toBe(`mailto:${mail?.textContent}`);
    expect(mail?.textContent).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/);
    expect(el.querySelector('a[href="#/about"]')).not.toBeNull();
  });

  it('has no placeholders left from a template', () => {
    expect(terms).not.toMatch(/\[(Tool Name|Your [^\]]*|Privacy Policy)\]/i);
    expect(terms).not.toMatch(/TODO|lorem/i);
  });

  it('is open to everybody, without a guard', () => {
    const route = routes.find((r) => r.path === 'terms');
    expect(route?.loadComponent).toBeDefined();
    expect(route?.canActivate).toBeUndefined();
  });
});
