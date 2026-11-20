import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { PageHeader } from './page-header';

@Component({
  imports: [PageHeader],
  template: `
    <app-page-header heading="Game sessions" subtitle="All campaigns.">
      <button type="button" class="own">Import</button>
    </app-page-header>
  `,
})
class Host {}

describe('PageHeader', () => {
  it('shows the title, the line under it and the page buttons, and goes back to the board with a worded button', () => {
    const navigate = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: { navigate } }] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('h1')?.textContent).toBe('Game sessions');
    expect(root.querySelector('p')?.textContent).toBe('All campaigns.');
    expect(root.querySelector('.actions .own')).not.toBeNull();

    const back = root.querySelector('[aria-label="Back to board"]') as HTMLElement;
    expect(back.textContent?.trim()).toBe('Board');
    back.click();
    expect(navigate).toHaveBeenCalledWith(['/board']);
  });

  it('leaves out the line under the title when there is none', () => {
    TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: {} }] });
    const fixture = TestBed.createComponent(PageHeader);
    fixture.componentRef.setInput('heading', 'Settings');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('p')).toBeNull();
  });
});
