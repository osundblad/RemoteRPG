import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ChangeNameDialog } from './change-name-dialog';

@Component({
  imports: [ChangeNameDialog],
  template: `
    <app-change-name-dialog
      value="Olle"
      [busy]="busy()"
      [error]="error()"
      (save)="saved.push($event)"
      (cancelled)="cancels = cancels + 1"
    />
  `,
})
class Host {
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly saved: string[] = [];
  cancels = 0;
}

describe('ChangeNameDialog', () => {
  function create() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const field = root.querySelector<HTMLInputElement>('input[name=displayName]')!;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const submit = (name: string) => {
      field.value = name;
      field.closest('form')!.requestSubmit();
    };
    return { fixture, root, field, button, submit, host: fixture.componentInstance };
  }

  it('is a dialog named Your name, with the name to change, at most 50 characters', () => {
    const { root, field } = create();
    expect(root.querySelector('[role=dialog] h2')?.textContent).toBe('Your name');
    expect(field.value).toBe('Olle');
    expect(field.maxLength).toBe(50);
  });

  it('sends the name as typed, never one of only spaces, and cancels with Cancel', () => {
    const { submit, button, host } = create();
    submit('   ');
    submit(' Olle the Bold ');
    expect(host.saved).toEqual([' Olle the Bold ']);
    button('Cancel').click();
    expect(host.cancels).toBe(1);
  });

  it('says why a name was refused, and waits while one is saved', () => {
    const { fixture, root, button, host } = create();
    host.error.set("Names that look like an admin's are only for admins");
    host.busy.set(true);
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('only for admins');
    expect(button('Save').disabled).toBe(true);
  });
});
