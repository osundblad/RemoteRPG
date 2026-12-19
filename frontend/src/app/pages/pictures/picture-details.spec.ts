import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { picture, pictureUse } from '../../../testing/pictures';
import { CampaignPicture } from '../../core/models';
import { PictureDetails } from './picture-details';

function render(shown: CampaignPicture, inputs: Partial<Record<string, unknown>> = {}) {
  const fixture = TestBed.createComponent(PictureDetails);
  fixture.componentRef.setInput('picture', shown);
  fixture.componentRef.setInput('src', '/img/large');
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const renamed: string[] = [];
  fixture.componentInstance.renamed.subscribe((name) => renamed.push(name));
  let deletes = 0;
  fixture.componentInstance.delete.subscribe(() => deletes++);
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();
  const field = root.querySelector('.name input') as HTMLInputElement;
  const type = (value: string, key?: string) => {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    if (key) {
      field.dispatchEvent(new KeyboardEvent('keydown', { key }));
    }
    fixture.detectChanges();
  };
  return { fixture, root, renamed, deletes: () => deletes, text, field, type };
}

describe('PictureDetails', () => {
  it('says a texture that comes with the app stays, and offers no Delete', () => {
    const { root, text } = render(picture('p', 'Planks', { type: 'FLOOR', builtin: 'planks@1' }));

    expect(text(root)).toContain('Comes with the app: it stays, for the floors that use it.');
    expect(text(root)).not.toContain('Nowhere');
    expect(root.querySelector('button.danger')).toBeNull();
    expect(root.querySelector('.hint')).toBeNull();
  });

  it('shows the folder isolated, so that a character turning text around in it turns nothing else', () => {
    const { root } = render(picture('p', 'Orc', { folder: 'Monsters' }));

    expect(root.querySelector('dd bdi')?.textContent).toBe('Monsters');
  });

  it('marks a map the players have not been shown, and names the campaign picture', () => {
    const { root, text } = render(
      picture('p', 'Orc', {
        uses: [
          pictureUse('TOKEN', 'Orc 1', 'Crypt', { mapHidden: true }),
          pictureUse('CAMPAIGN', null),
        ],
      }),
    );

    const groups = [...root.querySelectorAll('.uses > li')];
    expect(groups.map((li) => text(li.querySelector('strong')))).toEqual([
      'Crypt',
      "The campaign's picture",
    ]);
    expect(text(groups[0].querySelector('.muted'))).toBe('(hidden)');
    expect(text(groups[0].querySelector('.use-line'))).toBe('1 token: Orc 1');
    expect(groups[1].querySelector('.muted')).toBeNull();
    expect(text(root.querySelector('.hint'))).toBe(
      "Used by 1 token and as the campaign's picture: change or delete them first.",
    );
  });

  it('says how many other pictures show the same file, and leaves out pixels it does not know', () => {
    const { root, text } = render(
      picture('p', 'Leaf', { contentType: 'image/webp', width: null, height: null, size: 3000 }),
      { sameFile: 2 },
    );

    expect([...root.querySelectorAll('dt')].map((dt) => text(dt))).toEqual([
      'Kind',
      'File',
      'Added',
    ]);
    expect(text(root.querySelector('dd:nth-of-type(2)'))).toBe(
      'WebP, 2.9 KB · Same file as 2 other pictures (stored once)',
    );
  });

  it('asks for Delete, saying when it is under way', () => {
    const first = render(picture('p', 'Orc'));
    (first.root.querySelector('button.danger') as HTMLButtonElement).click();
    expect(first.deletes()).toBe(1);
    TestBed.resetTestingModule();

    const { root, text } = render(picture('p', 'Orc'), { deleting: true });
    const button = root.querySelector('button.danger') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(text(button)).toBe('Deleting...');
  });

  it('puts a blank name back rather than saving it, and saves nothing unchanged', () => {
    const { field, type, renamed } = render(picture('p', 'Orc'));

    type('   ', 'Enter');
    expect(field.value).toBe('Orc');
    type('Orc', 'Enter');
    field.dispatchEvent(new Event('blur'));

    expect(renamed).toEqual([]);
  });

  it('saves no new name while one is being saved', () => {
    const { type, renamed } = render(picture('p', 'Orc'), { saving: true });

    type('Orc chief', 'Enter');

    expect(renamed).toEqual([]);
  });

  it('shows the name of another picture when another is selected', () => {
    const { fixture, field, type } = render(picture('p', 'Orc'));
    type('Half typed');

    fixture.componentRef.setInput('picture', picture('q', 'Bat'));
    fixture.detectChanges();

    expect(field.value).toBe('Bat');
  });
});
