import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { RenameCampaignDialog } from './rename-campaign-dialog';

@Component({
  imports: [RenameCampaignDialog],
  template: `
    <app-rename-campaign-dialog
      name="Kryptan"
      [busy]="busy()"
      [error]="error()"
      (save)="saved.push($event)"
      (canceled)="cancels = cancels + 1"
    />
  `,
})
class Host {
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly saved: string[] = [];
  cancels = 0;
}

describe('RenameCampaignDialog', () => {
  function create() {
    const fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const field = root.querySelector<HTMLInputElement>('input[name=campaignName]')!;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const type = (name: string) => {
      field.value = name;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, root, field, button, type, host: fixture.componentInstance };
  }

  it('opens with the name selected, and says who sees the new one', () => {
    const { root, field } = create();
    expect(root.querySelector('[role=dialog] h2')?.textContent).toBe('Rename campaign');
    expect(field.value).toBe('Kryptan');
    expect(field.maxLength).toBe(100);
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 7]);
    expect(root.querySelector('.hint')?.textContent).toBe(
      'Everybody in the campaign sees the new name.',
    );
  });

  it('saves a new name trimmed, and neither an empty one nor the one it has', () => {
    const { button, type, field, host } = create();
    expect(button('Save').disabled).toBe(true);
    for (const same of ['   ', ' Kryptan ']) {
      type(same);
      expect(button('Save').disabled).toBe(true);
      field.form!.requestSubmit(); // Enter
    }
    expect(host.saved).toEqual([]);

    type(' Dark Woods ');
    button('Save').click();
    expect(host.saved).toEqual(['Dark Woods']);
    button('Cancel').click();
    expect(host.cancels).toBe(1);
  });

  it('says why a name was refused with the name typed kept, and waits while one is saved', () => {
    const { fixture, root, field, button, type, host } = create();
    type('Dark Woods');
    host.error.set('Could not rename the campaign. Try again.');
    host.busy.set(true);
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Could not rename');
    expect(field.value).toBe('Dark Woods');
    expect(button('Save').disabled).toBe(true);
    field.form!.requestSubmit();
    expect(host.saved).toEqual([]);
  });
});
