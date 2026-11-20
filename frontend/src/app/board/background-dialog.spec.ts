import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BackgroundSettings } from '../backgrounds/background-renderer';
import { BackgroundDialog } from './background-dialog';

describe('BackgroundDialog', () => {
  function setup(width = 30, height = 20) {
    const fixture = TestBed.createComponent(BackgroundDialog);
    const rendered: BackgroundSettings[] = [];
    const previews: BackgroundSettings[] = [];
    let finish: (file: File) => void = () => undefined;
    let fail: () => void = () => undefined;
    let report: (done: number) => void = () => undefined;
    fixture.componentRef.setInput('initialWidth', width);
    fixture.componentRef.setInput('initialHeight', height);
    fixture.componentRef.setInput(
      'render',
      (settings: BackgroundSettings, onProgress: (done: number) => void) => {
        rendered.push(settings);
        report = onProgress;
        return new Promise<File>((resolve, reject) => {
          finish = resolve;
          fail = () => reject(new Error('too big'));
        });
      },
    );
    fixture.componentRef.setInput('drawPreview', (_: HTMLCanvasElement, s: BackgroundSettings) =>
      previews.push(s),
    );
    const generated: File[] = [];
    let cancelled = 0;
    fixture.componentInstance.generated.subscribe((file) => generated.push(file));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = (text: string) =>
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(text),
      ) as HTMLButtonElement;
    const field = (label: string) =>
      el.querySelector(`[aria-label="${label}"]`) as HTMLInputElement & HTMLSelectElement;
    const change = (
      input: HTMLInputElement | HTMLSelectElement,
      value: string,
      event = 'change',
    ) => {
      input.value = value;
      input.dispatchEvent(new Event(event));
      fixture.detectChanges();
    };
    return {
      fixture,
      el,
      rendered,
      previews,
      generated,
      cancelled: () => cancelled,
      finish: (file: File) => finish(file),
      fail: () => fail(),
      report: (done: number) => report(done),
      button,
      field,
      change,
      settings: () => fixture.componentInstance.settings(),
    };
  }

  it('offers the board size, capped at the largest background, and draws a preview of the settings', async () => {
    const t = setup(30, 200);
    await t.fixture.whenStable();

    expect(t.field('Background width in squares').value).toBe('30');
    expect(t.field('Background height in squares').value).toBe('80');
    expect(t.settings()).toMatchObject({
      material: 'grass',
      patch: null,
      widthSquares: 30,
      heightSquares: 80,
    });
    expect(t.previews.at(-1)).toEqual(t.settings());
    // The two halves of the preview say what they are.
    const captions = [
      ...(t.fixture.nativeElement as HTMLElement).querySelectorAll('.captions span'),
    ];
    expect(captions.map((c) => c.textContent?.trim())).toEqual([
      'Whole map',
      'Close-up, at full size',
    ]);
  });

  it('takes the chosen materials, patch amount and size', async () => {
    const t = setup();
    t.change(t.field('Material'), 'flagstones');
    expect(t.field('Patch amount').disabled).toBe(true);
    t.change(t.field('Patch material'), 'grass');
    t.change(t.field('Patch amount'), '60', 'input');
    t.change(t.field('Background width in squares'), '12');
    t.change(t.field('Background height in squares'), '0');
    await t.fixture.whenStable();

    expect(t.field('Patch amount').disabled).toBe(false);
    expect(t.settings()).toMatchObject({
      material: 'flagstones',
      patch: 'grass',
      patchAmount: 0.6,
      widthSquares: 12,
      heightSquares: 1,
    });
    expect(t.previews.at(-1)).toEqual(t.settings());

    t.change(t.field('Patch material'), '');
    expect(t.settings().patch).toBeNull();
  });

  it('draws a new design with another seed', () => {
    const t = setup();
    const seed = t.settings().seed;
    t.button('New design').click();
    expect(t.settings().seed).not.toBe(seed);
  });

  it('generates the picture with the settings, shows the progress and emits the file', async () => {
    const t = setup();
    t.button('Generate').click();
    t.report(0.42);
    t.fixture.detectChanges();

    expect(t.rendered).toEqual([t.settings()]);
    expect(t.button('Generating').textContent).toContain('42%');
    expect(t.button('Generating').disabled).toBe(true);

    const file = new File(['x'], 'grass-1.webp', { type: 'image/webp' });
    t.finish(file);
    await t.fixture.whenStable();
    t.fixture.detectChanges();

    expect(t.generated).toEqual([file]);
    expect(t.button('Generate').disabled).toBe(false);
  });

  it('explains when the picture could not be made', async () => {
    const t = setup();
    t.button('Generate').click();
    t.fail();
    await t.fixture.whenStable();
    t.fixture.detectChanges();

    expect(t.generated).toEqual([]);
    expect(t.el.querySelector('.problem')?.textContent).toContain('Could not generate');
  });

  it('cancels, but not while generating', () => {
    const t = setup();
    t.button('Generate').click();
    t.fixture.detectChanges();
    t.button('Cancel').click();
    expect(t.cancelled()).toBe(0);

    t.fail();
    return t.fixture.whenStable().then(() => {
      t.button('Cancel').click();
      expect(t.cancelled()).toBe(1);
    });
  });

  it('says when the picture replaces the map picture', () => {
    const t = setup();
    expect(t.el.textContent).not.toContain('replaces');
    t.fixture.componentRef.setInput('replaces', true);
    t.fixture.detectChanges();
    expect(t.el.textContent).toContain("replaces the map's current picture");
  });
});
