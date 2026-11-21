import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ErrorBanner } from './error-banner';

describe('ErrorBanner', () => {
  it('announces the message and says when it is dismissed', () => {
    const fixture = TestBed.createComponent(ErrorBanner);
    fixture.componentRef.setInput('message', 'The server is not answering.');
    fixture.detectChanges();
    let dismissed = 0;
    fixture.componentInstance.dismissed.subscribe(() => dismissed++);
    const root = fixture.nativeElement as HTMLElement;

    expect(root.getAttribute('role')).toBe('alert');
    expect(root.textContent).toContain('The server is not answering.');
    root.querySelector('button')!.click();

    expect(dismissed).toBe(1);
  });
});
