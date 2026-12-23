import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ADMIN_OF_THIS_SERVER, AdminMark } from './admin-mark';

describe('AdminMark', () => {
  function create(focusable: boolean) {
    const fixture = TestBed.createComponent(AdminMark);
    fixture.componentRef.setInput('focusable', focusable);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, mark: root.querySelector('.admin-mark') as HTMLElement };
  }

  it('is a shield that says it marks an admin of this server', () => {
    const { mark } = create(false);

    expect(mark.getAttribute('role')).toBe('img');
    expect(mark.getAttribute('aria-label')).toBe(ADMIN_OF_THIS_SERVER);
    expect(ADMIN_OF_THIS_SERVER).toBe('Admin of this server');
    expect(mark.querySelector('app-icon')).not.toBeNull();
  });

  it('takes keyboard focus only where it is asked to, so the dice log gets no stop per line', () => {
    expect(create(false).mark.hasAttribute('tabindex')).toBe(false);
    expect(create(true).mark.getAttribute('tabindex')).toBe('0');
  });

  it('shows its words on focus', () => {
    const { fixture, mark } = create(true);

    mark.dispatchEvent(new FocusEvent('focusin'));
    fixture.detectChanges();

    expect(document.querySelector('[role="tooltip"]')?.textContent?.trim()).toBe(
      ADMIN_OF_THIS_SERVER,
    );
  });
});
