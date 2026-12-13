import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { App } from './app';
import { ConfirmService } from './ui/confirm';
import { NoticeService } from './ui/notices';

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

  it('shows the notices pages tell through the NoticeService, over any page', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    TestBed.inject(NoticeService).success('Deleted 5 pictures.');
    fixture.detectChanges();

    expect(root.querySelector('app-notice-host [role=status]')?.textContent?.trim()).toBe(
      'Deleted 5 pictures.',
    );
    TestBed.inject(NoticeService).clear();
  });

  it("keeps the browser's menu shut on the app while it runs, but in text fields", () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const field = document.createElement('input');
    document.body.append(field);
    const rightClick = (target: Element) => {
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      target.dispatchEvent(menu);
      return menu.defaultPrevented;
    };

    expect(rightClick(fixture.nativeElement as HTMLElement)).toBe(true);
    expect(rightClick(field)).toBe(false);
    fixture.destroy();
    expect(rightClick(document.body)).toBe(false);
    field.remove();
  });
});
