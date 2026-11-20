import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyButton, copyToClipboard } from './copy-button';

/** A stand-in for the browser's ClipboardItem, keeping what it was made with. */
class FakeClipboardItem {
  constructor(readonly items: Record<string, Promise<Blob>>) {}
}

/** A promise settled from outside, like an answer from the server still on its way. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The text of the first item written with clipboard.write, once its promise is settled. */
async function writtenText(write: ReturnType<typeof vi.fn>): Promise<string> {
  const [[items]] = write.mock.calls as [[FakeClipboardItem[]]];
  return (await items[0].items['text/plain']).text();
}

describe('copyToClipboard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('writes text that is there at once as plain text', async () => {
    const writeText = vi.fn(async () => undefined);
    const write = vi.fn(async () => undefined);
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { writeText, write } });

    await copyToClipboard('plain');

    expect(writeText).toHaveBeenCalledWith('plain');
    expect(write).not.toHaveBeenCalled();
  });

  it('writes text still being made in a ClipboardItem at once, within the click (for Safari)', async () => {
    const write = vi.fn(async (items: FakeClipboardItem[]) => {
      await items[0].items['text/plain'];
    });
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { writeText, write } });
    const link = deferred<string>();

    const copied = copyToClipboard(link.promise);
    expect(write).toHaveBeenCalledTimes(1); // before the text is there
    link.resolve('https://example.org/join');
    await copied;

    expect(await writtenText(write)).toBe('https://example.org/join');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('writes the text once it is there where there is no ClipboardItem, or writing one fails', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await copyToClipboard(Promise.resolve('no item'));
    expect(writeText).toHaveBeenLastCalledWith('no item');

    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    const write = vi.fn(async () => Promise.reject(new Error('Not allowed')));
    vi.stubGlobal('navigator', { clipboard: { writeText, write } });
    await copyToClipboard(Promise.resolve('item refused'));
    expect(writeText).toHaveBeenLastCalledWith('item refused');
  });

  it('rejects with the reason the text could not be made, and where there is no clipboard', async () => {
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    const write = vi.fn(async (items: FakeClipboardItem[]) => {
      await items[0].items['text/plain'];
    });
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(), write } });
    await expect(copyToClipboard(Promise.reject(new Error('Server down')))).rejects.toThrow(
      'Server down',
    );

    vi.stubGlobal('navigator', {});
    await expect(copyToClipboard('text')).rejects.toThrow();
  });
});

describe('CopyButton', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function create(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(CopyButton);
    fixture.componentRef.setInput('label', 'Copy invite link');
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    const button = root.querySelector('button')!;
    const field = () => root.querySelector<HTMLInputElement>('input.fallback');
    const press = async () => {
      button.click();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, root, button, field, press };
  }

  it('copies the text and says Copied for two seconds, to screen readers too', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { fixture, root, button } = create({ text: 'https://example.org/#/join/ABCD' });

    button.click();
    await vi.advanceTimersByTimeAsync(0); // the clipboard's answer
    fixture.detectChanges();
    expect(writeText).toHaveBeenCalledWith('https://example.org/#/join/ABCD');
    expect(button.textContent?.trim()).toBe('Copied');
    expect(root.querySelector('[role=status]')?.textContent?.trim()).toBe('Copied');

    vi.advanceTimersByTime(1999);
    fixture.detectChanges();
    expect(button.textContent?.trim()).toBe('Copied');
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(button.textContent?.trim()).toBe('Copy invite link');
    expect(root.querySelector('[role=status]')?.textContent?.trim()).toBe('');
    root.remove();
  });

  it('keeps the look and name of the place it is in', () => {
    const plain = create({ text: 'a' });
    expect(plain.button.classList).toContain('small');
    expect(plain.button.classList).not.toContain('primary');
    expect(plain.button.hasAttribute('aria-label')).toBe(false);
    plain.root.remove();

    const { root, button } = create({
      text: 'a',
      primary: true,
      ariaLabel: 'Rejoin link for Alice',
      tooltip: 'Copy a personal link',
    });
    expect(button.classList).toContain('primary');
    expect(button.getAttribute('aria-label')).toBe('Rejoin link for Alice');
    expect(button.title).toBe('Copy a personal link');
    root.remove();
  });

  it('makes the text only when pressed, and copies it once it is made', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const make = vi.fn(async () => 'made link');
    const { button, press, root } = create({ text: make });
    expect(make).not.toHaveBeenCalled();

    await press();
    expect(make).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith('made link');
    expect(button.textContent?.trim()).toBe('Copied');
    root.remove();
  });

  it('shows the text in a selected, read-only field instead of a prompt when the browser does not let it copy', async () => {
    const prompt = vi.fn();
    vi.stubGlobal('prompt', prompt);
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('Not allowed'))) },
    });
    const { fixture, button, field, press, root } = create({
      text: 'https://example.org/#/join/ABCD',
      fieldLabel: 'Invite link',
    });

    await press();
    TestBed.tick();
    expect(prompt).not.toHaveBeenCalled();
    expect(button.textContent?.trim()).toBe('Copy invite link');
    const shown = field()!;
    expect(shown.value).toBe('https://example.org/#/join/ABCD');
    expect(shown.readOnly).toBe(true);
    expect(shown.getAttribute('aria-label')).toBe('Invite link');
    expect(document.activeElement).toBe(shown);
    expect([shown.selectionStart, shown.selectionEnd]).toEqual([0, shown.value.length]);

    shown.dispatchEvent(new FocusEvent('blur'));
    fixture.detectChanges();
    expect(field()).toBeNull();
    root.remove();
  });

  it('shows the field where the page has no clipboard at all (not served over HTTPS)', async () => {
    vi.stubGlobal('navigator', {});
    const { field, press, root } = create({ text: async () => 'made link' });
    await press();
    expect(field()?.value).toBe('made link');
    root.remove();
  });

  it('says so when the text cannot be made, without a field or an unhandled failure', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { fixture, button, field, press, root } = create({
      text: async () => Promise.reject(new Error('Server down')),
      failure: 'Could not make the link.',
    });

    await press();
    expect(writeText).not.toHaveBeenCalled();
    expect(field()).toBeNull();
    expect(root.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Could not make the link.',
    );
    expect(button.textContent?.trim()).toBe('Copy invite link');

    // Pressed again and made this time: the message goes.
    fixture.componentRef.setInput('text', async () => 'made link');
    await press();
    expect(root.querySelector('[role=alert]')).toBeNull();
    expect(button.textContent?.trim()).toBe('Copied');
    root.remove();
  });
});
