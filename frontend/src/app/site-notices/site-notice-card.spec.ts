import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { NoticeLevel } from '../core/models';
import { SiteNoticeCard } from './site-notice-card';

function render(level: NoticeLevel, text: string): HTMLElement {
  const fixture = TestBed.createComponent(SiteNoticeCard);
  fixture.componentRef.setInput('level', level);
  fixture.componentRef.setInput('text', text);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('SiteNoticeCard', () => {
  it.each([
    ['CRITICAL', 'critical', 'Critical:'],
    ['WARNING', 'warning', 'Warning:'],
    ['INFO', 'info', 'Info:'],
  ] as const)('tells %s by its color, its icon and its name', (level, css, name) => {
    const el = render(level, 'Text');

    expect(el.classList).toContain(css);
    expect(el.querySelector('app-icon svg path')).not.toBeNull();
    expect(el.querySelector('.sr-only')?.textContent).toBe(name);
  });

  it('formats the text and keeps its lines', () => {
    const el = render('INFO', '**Down** tonight.\nBack at [22:00](https://example.com)');

    expect(el.querySelector('.md strong')?.textContent).toBe('Down');
    expect(el.querySelector('.md br')).not.toBeNull();
    expect(el.querySelector('.md a')?.getAttribute('target')).toBe('_blank');
  });
});
