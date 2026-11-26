import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileButton } from './file-button';

@Component({
  imports: [FileButton],
  template: `
    @if (shown()) {
      <button
        type="button"
        class="small"
        appFileButton
        accept=".zip"
        [multiple]="multiple()"
        fileInputName="maps"
        (picked)="picked.push($event)"
      >
        Import
      </button>
    }
  `,
})
class Host {
  readonly shown = signal(true);
  readonly multiple = signal(false);
  readonly picked: File[][] = [];
}

describe('FileButton', () => {
  afterEach(() => document.body.replaceChildren());

  async function create() {
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const input = () => root.querySelector<HTMLInputElement>('input[type=file]');
    const choose = (files: File[]) => {
      Object.defineProperty(input()!, 'files', { value: files, configurable: true });
      input()!.dispatchEvent(new Event('change'));
    };
    return { fixture, root, host: fixture.componentInstance, input, choose };
  }

  it('puts a file input after the button, hidden from the keyboard and screen readers', async () => {
    const { root, input } = await create();
    const button = root.querySelector('button')!;
    expect(button.nextElementSibling).toBe(input());
    expect(button.className).toBe('small');
    expect(input()!.accept).toBe('.zip');
    expect(input()!.multiple).toBe(false);
    expect(input()!.name).toBe('maps');
    expect(input()!.tabIndex).toBe(-1);
    expect(input()!.getAttribute('aria-hidden')).toBe('true');
    expect(input()!.classList.contains('sr-only')).toBe(true);
  });

  it('opens the file chooser when the button is pressed', async () => {
    const { root, input } = await create();
    const opened = vi.spyOn(input()!, 'click').mockImplementation(() => undefined);
    root.querySelector('button')!.click();
    expect(opened).toHaveBeenCalledOnce();
  });

  it('hands on the files chosen, and nothing when none are, ready to pick the same again', async () => {
    const { host, input, choose } = await create();
    const files = [new File(['a'], 'a.zip'), new File(['b'], 'b.zip')];
    choose(files);
    expect(host.picked).toEqual([files]);
    expect(input()!.value).toBe('');
    choose([]);
    expect(host.picked).toHaveLength(1);
  });

  it('takes several files when asked to', async () => {
    const { fixture, host, input } = await create();
    host.multiple.set(true);
    fixture.detectChanges();
    expect(input()!.multiple).toBe(true);
  });

  it('takes the input away with the button', async () => {
    const { fixture, host, input } = await create();
    host.shown.set(false);
    fixture.detectChanges();
    expect(input()).toBeNull();
  });
});
