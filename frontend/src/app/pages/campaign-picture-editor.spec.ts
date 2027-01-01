import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { PICTURE_CHANGED_SINCE, PictureUploads } from '../uploads/picture-uploads.service';
import { NoticeService } from '../ui/notices';
import { ImageSelector } from '../board/image-selector';
import { CampaignPictureEditor } from './campaign-picture-editor';

interface Board {
  settings: { campaignImageId?: string | null };
  maps: { id: string; name: string; mapImageId: string | null }[];
}

describe('CampaignPictureEditor', () => {
  let board: ReturnType<typeof signal<Board>>;
  let setCampaignPicture: ReturnType<typeof vi.fn>;
  let uploadImage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    board = signal<Board>({
      settings: { campaignImageId: null },
      maps: [
        { id: 'm1', name: 'Town', mapImageId: 'town-picture' },
        { id: 'm2', name: 'Empty', mapImageId: null },
        { id: 'm3', name: 'Cave', mapImageId: 'cave-picture' },
      ],
    });
    setCampaignPicture = vi.fn(async (imageId: string | null) =>
      board.update((b) => ({ ...b, settings: { campaignImageId: imageId } })),
    );
    uploadImage = vi.fn(async () => 'uploaded');
  });

  function create() {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          me: signal({ sessionId: 's1' }),
          isGm: signal(true),
          requireSessionId: () => 's1',
          // As when the GM comes here from Player view: this picture does not depend on the board.
          viewAsPlayers: signal(true),
          boardIsCurrent: () => false,
          board,
          setCampaignPicture,
          uploadImage,
          listBackgroundImages: vi.fn(async () => []),
          imageUrl: (id: string, size?: number) => `/img/${id}?size=${size}`,
        }),
      ],
    });
    const fixture = TestBed.createComponent(CampaignPictureEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const select = () =>
      root.querySelector<HTMLSelectElement>('select[aria-label="Use the picture of a map"]');
    const selector = () =>
      fixture.debugElement.query(By.directive(ImageSelector)).componentInstance as ImageSelector;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, root, select, selector, settle };
  }

  it('says there is no picture yet, and offers the maps that have one', () => {
    const { root, select } = create();
    expect(root.querySelector('.preview.none')?.textContent?.trim()).toBe('No picture');
    expect([...select()!.options].map((o) => o.textContent?.trim())).toEqual([
      'Choose a map...',
      'Town',
      'Cave',
    ]);
  });

  it("makes a map's picture the campaign's picture, and shows it", async () => {
    const { root, select, settle } = create();
    select()!.value = 'cave-picture';
    select()!.dispatchEvent(new Event('change'));
    await settle();

    expect(setCampaignPicture).toHaveBeenCalledWith('cave-picture');
    const preview = root.querySelector<HTMLImageElement>('img.preview')!;
    expect(preview.getAttribute('src')).toBe('/img/cave-picture?size=256');
    expect(select()!.value).toBe('cave-picture');
  });

  it('makes another picture the campaign’s, uploads a file for it, and takes it away again', async () => {
    const { selector, settle } = create();
    selector().imageChosen.emit({ id: 'chosen' } as never);
    await settle();
    expect(setCampaignPicture).toHaveBeenLastCalledWith('chosen');
    expect(selector().clearable()).toBe(true);

    selector().fileChosen.emit(new File(['x'], 'castle.png', { type: 'image/png' }));
    await settle();
    expect(uploadImage).toHaveBeenCalledWith(expect.any(File), 'BACKGROUND');
    expect(setCampaignPicture).toHaveBeenLastCalledWith('uploaded');

    selector().cleared.emit();
    await settle();
    expect(setCampaignPicture).toHaveBeenLastCalledWith(null);
  });

  it('takes the original of an upload made smaller when asked, unless the picture is another by then', async () => {
    const { selector, settle } = create();
    const small = new File(['x'], 'castle.jpg');
    vi.spyOn(TestBed.inject(PictureUploads), 'smaller').mockResolvedValue(small);
    const notices = TestBed.inject(NoticeService);
    const original = new File(['xxx'], 'castle.png');
    selector().fileChosen.emit(original);
    await settle();
    expect(uploadImage).toHaveBeenCalledWith(small, 'BACKGROUND');
    uploadImage.mockResolvedValueOnce('original');
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(setCampaignPicture).toHaveBeenLastCalledWith('original'));

    selector().fileChosen.emit(original);
    await settle();
    board.update((b) => ({ ...b, settings: { campaignImageId: 'other' } }));
    setCampaignPicture.mockClear();
    notices.act(notices.notices()[0].id);
    await vi.waitFor(() => expect(uploadImage).toHaveBeenLastCalledWith(original, 'BACKGROUND'));
    await settle();
    expect(setCampaignPicture).not.toHaveBeenCalled();
    expect(notices.notices().map((n) => n.text)).toContain(PICTURE_CHANGED_SINCE);
  });

  it('leaves a picture taken away while another was uploaded', async () => {
    const { fixture, settle } = create();
    let uploaded!: (id: string) => void;
    uploadImage.mockReturnValueOnce(new Promise((resolve) => (uploaded = resolve)));
    const editor = fixture.componentInstance;
    const first = editor['upload'](new File(['x'], 'castle.png'));
    await editor['choose'](null);
    uploaded('late');
    await first;
    await settle();
    expect(setCampaignPicture).not.toHaveBeenCalledWith('late');
  });

  it('does nothing for the empty choice, and offers no maps when none has a picture', async () => {
    const { select, settle, fixture } = create();
    select()!.value = '';
    select()!.dispatchEvent(new Event('change'));
    await settle();
    expect(setCampaignPicture).not.toHaveBeenCalled();

    board.update((b) => ({ ...b, maps: [{ id: 'm2', name: 'Empty', mapImageId: null }] }));
    fixture.detectChanges();
    expect(select()).toBeNull();
  });

  it('says why the server refused it', async () => {
    setCampaignPicture.mockRejectedValueOnce(
      new HttpErrorResponse({
        status: 400,
        error: { message: "That picture is not one of the campaign's" },
      }),
    );
    const { root, selector, settle } = create();
    selector().imageChosen.emit({ id: 'theirs' } as never);
    await settle();

    expect(root.querySelector('[role=alert]')?.textContent).toContain("not one of the campaign's");
  });
});
