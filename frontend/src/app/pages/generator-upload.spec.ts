import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { GeneratorUploadResult, UploadFileKind } from '../core/generator-models';
import { GeneratorApiService } from '../core/generator-api.service';
import { GeneratorUpload } from './generator-upload';
import { NoticeService } from '../ui/notices';

const result = (changes: Partial<GeneratorUploadResult> = {}): GeneratorUploadResult => ({
  added: [],
  replaced: [],
  errors: [],
  conflicts: [],
  undecided: [],
  toFix: [],
  ...changes,
});

function render(
  upload = vi.fn(
    (
      _projectId: string,
      _files: File[],
      _replace: boolean,
      _kinds: Record<string, UploadFileKind>,
    ): Observable<GeneratorUploadResult> => of(result({ added: ['direction'] })),
  ),
) {
  TestBed.configureTestingModule({
    providers: [{ provide: GeneratorApiService, useValue: { upload } }],
  });
  const fixture = TestBed.createComponent(GeneratorUpload);
  const afterUpload = vi.fn(async (_result: GeneratorUploadResult) => undefined);
  fixture.componentRef.setInput('projectId', 'p1');
  fixture.componentRef.setInput('afterUpload', afterUpload);
  const problems: (string | null)[] = [];
  const told = () =>
    TestBed.inject(NoticeService)
      .notices()
      .map(({ kind, text }) => `${kind}: ${text}`);
  fixture.componentInstance.problem.subscribe((p) => problems.push(p));
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  const choose = async (...names: string[]) => {
    const input = root.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: names.map((name) => new File(['{}'], name)),
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await settle();
  };
  const dialogButton = (label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].find(
      (b) => b.textContent?.trim() === label,
    );
  return { fixture, root, upload, afterUpload, told, problems, settle, choose, dialogButton };
}

describe('GeneratorUpload', () => {
  it('uploads the files chosen, says what was added and lets the page load its lists before it is done', async () => {
    let finish!: () => void;
    const { fixture, root, upload, afterUpload, told, problems, choose } = render();
    afterUpload.mockImplementation(
      () => new Promise<undefined>((r) => (finish = () => r(undefined))),
    );

    await choose('direction.json', 'orc.yaml');

    expect(upload).toHaveBeenCalledWith('p1', [expect.any(File), expect.any(File)], false, {});
    expect(told()).toEqual(['success: Added direction.']);
    expect(problems).toEqual([null]);
    expect(afterUpload).toHaveBeenCalledWith(result({ added: ['direction'] }));
    expect(fixture.componentInstance.uploading()).toBe(true);
    expect(root.querySelector('button')?.textContent?.trim()).toBe('Uploading...');

    finish();
    await new Promise((resolve) => setTimeout(resolve));
    expect(fixture.componentInstance.uploading()).toBe(false);
  });

  it('says what an upload left out and what is to be fixed', async () => {
    const { problems, choose } = render(
      vi.fn(() =>
        of(
          result({
            added: ['loot'],
            errors: ['notes.txt: empty'],
            toFix: ['loot: not valid JSON5'],
          }),
        ),
      ),
    );
    await choose('loot.json5');

    expect(problems.at(-1)).toBe(
      'Left out:\nnotes.txt: empty\n\nAdded, but to be fixed in the Raw tab:\nloot: not valid JSON5',
    );
  });

  it('asks before replacing what the project has, naming tables and forms, and replaces on Replace', async () => {
    const upload = vi.fn(
      (
        _projectId: string,
        _files: File[],
        replace: boolean,
        _kinds: Record<string, UploadFileKind>,
      ) =>
        of(
          replace
            ? result({ replaced: ['paths', 'orc.yaml'] })
            : result({ conflicts: ['paths', 'orc.yaml'] }),
        ),
    );
    const { root, told, choose, dialogButton, settle } = render(upload);
    await choose('paths.json', 'orc.yaml');

    const dialog = root.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('Replace tables and forms?');
    expect(dialog.textContent).toContain('The project already has paths, orc.yaml. Replace them');

    dialogButton('Replace')!.click();
    await settle();

    expect(upload).toHaveBeenLastCalledWith('p1', [expect.any(File), expect.any(File)], true, {});
    expect(told().at(-1)).toBe('success: Replaced paths, orc.yaml.');
    expect(root.querySelector('[role=dialog]')).toBeNull();
  });

  it('heads the question by what is replaced', async () => {
    const heading = async (conflicts: string[]) => {
      TestBed.resetTestingModule();
      const { root, choose } = render(vi.fn(() => of(result({ conflicts }))));
      await choose('upload.zip');
      return root.querySelector('[role=dialog] h2')?.textContent;
    };

    expect(await heading(['paths'])).toBe('Replace tables?');
    expect(await heading(['orc.yaml', 'elf.yaml'])).toBe('Replace forms?');
  });

  it('says that nothing was uploaded when the one file that is not clearly a table is cancelled', async () => {
    const upload = vi.fn(() =>
      of(result({ undecided: [{ file: 'loot.json5', reason: 'not valid JSON5' }] })),
    );
    const { root, told, choose, dialogButton, settle, afterUpload } = render(upload);
    await choose('loot.json5');
    expect(root.querySelector('[role=dialog]')?.textContent).toContain('Table or form?');

    dialogButton('Cancel')!.click();
    await settle();

    expect(upload).toHaveBeenCalledTimes(1);
    expect(afterUpload).not.toHaveBeenCalled();
    expect(told().at(-1)).toBe('info: Nothing was uploaded.');
  });

  it('counts a failure of the page after the upload as the upload failing', async () => {
    const { fixture, afterUpload, problems, choose } = render();
    afterUpload.mockRejectedValueOnce(new Error('offline'));
    await choose('direction.json');

    expect(problems.at(-1)).toBe('Could not upload the files.');
    expect(fixture.componentInstance.uploading()).toBe(false);
  });

  it('keeps Upload off while the page is busy adding sample tables', () => {
    const { fixture, root } = render();
    fixture.componentRef.setInput('uploading', true);
    fixture.detectChanges();

    expect(root.querySelector('button')?.disabled).toBe(true);
  });

  it('says that the upload failed when the server cannot be reached', async () => {
    const failing = new Subject<GeneratorUploadResult>();
    const { problems, choose } = render(vi.fn(() => failing));
    const done = choose('direction.json');
    failing.error(new Error('offline'));
    await done;

    expect(problems).toEqual([null, 'Could not upload the files.']);
  });

  it('uploads nothing when no file was chosen', async () => {
    const { upload, choose } = render(vi.fn(() => throwError(() => new Error('not called'))));
    await choose();

    expect(upload).not.toHaveBeenCalled();
  });
});
