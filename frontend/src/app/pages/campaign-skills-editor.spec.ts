import { signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignSkill } from '../core/models';
import { CampaignSkillsEditor } from './campaign-skills-editor';
import { NoticeService } from '../ui/notices';

const perception: CampaignSkill = { id: 'g1', name: 'Uppfattning', group: true };
const listen: CampaignSkill = { id: 'k1', name: 'Lyssna', group: false };
const sneak: CampaignSkill = { id: 'k2', name: 'Smyga', group: false };

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('CampaignSkillsEditor', () => {
  let saveCampaignSkills: ReturnType<typeof vi.fn>;
  let grantAllHeldExperience: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignSkills = vi.fn(async () => undefined);
    grantAllHeldExperience = vi.fn(async () => 2);
  });

  function create(trackExperience = false) {
    const board = signal({ skills: [perception, listen, sneak], trackExperience });
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ board, saveCampaignSkills, grantAllHeldExperience })],
    });
    const fixture = TestBed.createComponent(CampaignSkillsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      ) as HTMLButtonElement;
    const inputs = (label: string) => [
      ...root.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"]`),
    ];
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const click = async (label: string) => {
      button(label).click();
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    return { fixture, root, button, inputs, type, click };
  }

  it('lists the groups as headings among the skills and saves new ones at the end', async () => {
    const { root, button, inputs, type, click } = create();
    expect(inputs('Group name').map((i) => i.value)).toEqual(['Uppfattning']);
    expect(inputs('Skill name').map((i) => i.value)).toEqual(['Lyssna', 'Smyga']);
    expect(root.querySelector('li.group input')?.getAttribute('aria-label')).toBe('Group name');
    expect(button('Save').disabled).toBe(true);

    await click('Add group');
    type(inputs('Group name').at(-1)!, ' Tjuvfärdigheter ');
    await click('Add skill');
    type(inputs('Skill name').at(-1)!, 'Gömma Sig');
    await click('Save');

    expect(saveCampaignSkills).toHaveBeenCalledWith(
      [
        perception,
        listen,
        sneak,
        { id: null, name: 'Tjuvfärdigheter', group: true },
        { id: null, name: 'Gömma Sig', group: false },
      ],
      false,
    );
  });

  it('refuses missing names and skills named twice, but not groups named twice', async () => {
    const { root, button, inputs, type, click } = create();
    await click('Add skill');
    expect(root.querySelector('.problem')?.textContent).toContain('Every skill needs a name');
    type(inputs('Skill name').at(-1)!, 'lyssna');
    expect(root.querySelector('.problem')?.textContent).toContain('two skills called lyssna');
    expect(button('Save').disabled).toBe(true);

    type(inputs('Skill name').at(-1)!, 'Simma');
    await click('Add group');
    expect(root.querySelector('.problem')?.textContent).toContain('Every group needs a name');
    type(inputs('Group name').at(-1)!, 'Uppfattning');
    expect(root.querySelector('.problem')).toBeNull();
    expect(button('Save').disabled).toBe(false);
  });

  it('saves a renamed skill under its id and a removed group without asking', async () => {
    const { button, inputs, type, click } = create();
    expect(button('Remove Uppfattning').classList).toContain('trash');
    expect(button('Remove Uppfattning').title).toBe('Remove from the list');
    type(inputs('Skill name')[1], 'Smyga Osedd');
    await click('Remove Uppfattning');
    await click('Save');
    expect(saveCampaignSkills).toHaveBeenCalledWith(
      [listen, { ...sneak, name: 'Smyga Osedd' }],
      false,
    );
  });

  it('shows why the server refused the list', async () => {
    saveCampaignSkills.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Too many skills' } }),
    );
    const { root, inputs, type, click } = create();
    type(inputs('Skill name')[0], 'Höra');
    await click('Save');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Too many skills');
  });

  it('saves whether experience is tracked with the list', async () => {
    const { fixture, root, button, click } = create();
    const track = root.querySelector('.track input') as HTMLInputElement;
    const check = () => {
      track.checked = true;
      track.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    expect(track.closest('label')?.textContent).toContain('Track experience per skill');
    expect(track.checked).toBe(false);
    check();
    expect(button('Save').disabled).toBe(false);
    await click('Revert');
    expect(track.checked).toBe(false);
    check();
    await click('Save');
    expect(saveCampaignSkills).toHaveBeenCalledWith([perception, listen, sneak], true);
  });

  it('grants all held experience once confirmed, while experience is tracked', async () => {
    expect(create().button('Grant all held experience')).toBeUndefined();
    TestBed.resetTestingModule();
    const { root, click } = create(true);
    await click('Grant all held experience');
    expect(root.textContent).toContain('Grant all held experience?');
    expect(grantAllHeldExperience).not.toHaveBeenCalled();
    await click('Grant');
    expect(grantAllHeldExperience).toHaveBeenCalledTimes(1);
    expect(told()).toEqual(['success: Granted to 2 characters.']);
  });

  it('tells when no character had held experience, or the experience could not be granted', async () => {
    const { click } = create(true);
    grantAllHeldExperience.mockResolvedValueOnce(0);
    await click('Grant all held experience');
    await click('Grant');
    expect(told()).toEqual(['info: No character had held experience.']);

    grantAllHeldExperience.mockRejectedValueOnce(new Error('offline'));
    await click('Grant all held experience');
    await click('Grant');
    expect(told()).toEqual([
      'info: No character had held experience.',
      'error: Could not grant the held experience.',
    ]);
  });
});
