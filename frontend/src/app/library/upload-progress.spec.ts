import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { FailedUpload, UploadRun } from './library-uploader';
import { UploadProgress } from './upload-progress';

const failed = (title: string): FailedUpload => ({
  picture: { title, name: null, labels: [], open: () => Promise.reject(new Error()) },
  reason: 'Too large',
});

async function setup(run: Partial<UploadRun>, stopping = false) {
  const fixture = TestBed.createComponent(UploadProgress);
  fixture.componentRef.setInput('run', {
    uploading: false,
    total: 300,
    uploaded: 40,
    failed: [],
    left: [],
    stoppedBy: null,
    ...run,
  });
  fixture.componentRef.setInput('stopping', stopping);
  const said: string[] = [];
  fixture.componentInstance.stop.subscribe(() => said.push('stop'));
  fixture.componentInstance.goOn.subscribe(() => said.push('goOn'));
  fixture.componentInstance.closed.subscribe(() => said.push('closed'));
  await fixture.whenStable();
  const el: HTMLElement = fixture.nativeElement;
  return {
    said,
    el,
    text: el.textContent!.replace(/\s+/g, ' ').trim(),
    buttons: [...el.querySelectorAll('button')],
  };
}

describe('UploadProgress', () => {
  it('counts the pictures as they go, and can be stopped', async () => {
    const { el, text, buttons, said } = await setup({ uploading: true, failed: [failed('a')] });

    expect(text).toContain('Uploading 42 of 300...');
    expect(el.querySelector('progress')!.value).toBe(41);
    buttons[0].click();
    expect(said).toEqual(['stop']);
  });

  it('says that it is stopping', async () => {
    const { buttons } = await setup({ uploading: true }, true);

    expect(buttons[0].disabled).toBe(true);
    expect(buttons[0].textContent).toContain('Stopping...');
  });

  it('lists the pictures that failed, the first twenty by name, to try again', async () => {
    const { el, text, buttons, said } = await setup({
      failed: Array.from({ length: 23 }, (_, i) => failed(`picture ${i}`)),
    });

    expect(text).toContain('40 of 300 pictures uploaded. 23 failed:');
    expect(el.querySelectorAll('li')).toHaveLength(21);
    expect(el.querySelector('li')!.textContent).toBe('picture 0: Too large');
    expect(text).toContain('and 3 more');
    buttons.forEach((b) => b.click());
    expect(buttons[0].textContent).toContain('Try again');
    expect(said).toEqual(['goOn', 'closed']);
  });

  it('says why it stopped, and goes on with the rest', async () => {
    const { text, buttons } = await setup({ stoppedBy: 'Not now.', left: [failed('a').picture] });

    expect(text).toContain('It stopped: Not now.');
    expect(buttons[0].textContent).toContain('Continue');
  });
});
