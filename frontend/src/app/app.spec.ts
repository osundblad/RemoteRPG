import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { App } from './app';
import { ConfirmService } from './ui/confirm';

describe('App', () => {
  it('shows the questions pages ask through the ConfirmService, over any page', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role=dialog]')).toBeNull();

    const answer = TestBed.inject(ConfirmService).ask({
      heading: 'Leave without saving the changes?',
      message: 'What is not saved on this page is lost.',
      confirmLabel: 'Leave',
    });
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog] h2')?.textContent).toBe(
      'Leave without saving the changes?',
    );

    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Leave')!.click();
    fixture.detectChanges();
    await expect(answer).resolves.toBe(true);
    expect(root.querySelector('[role=dialog]')).toBeNull();
  });
});
