import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { CampaignImport } from '../core/campaign-import';
import { SessionInfo } from '../core/models';
import { ImportedCampaign } from './imported-campaign';

const info = {
  sessionId: 's9',
  sessionName: 'The Lost Mine',
  joinCode: 'NEWCODE9',
  participantId: 'p-gm9',
  displayName: 'Gwen',
  role: 'GM',
} as SessionInfo;

describe('ImportedCampaign', () => {
  function render(imported: SessionInfo | null) {
    const importer = {
      imported: signal(imported),
      opening: signal(false),
      open: vi.fn(),
      dismissImported: vi.fn(() => importer.imported.set(null)),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: CampaignImport, useValue: importer }],
    });
    const fixture = TestBed.createComponent(ImportedCampaign);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      )!;
    return { fixture, root, importer, button };
  }

  it('shows nothing before a campaign is imported', () => {
    expect(render(null).root.textContent?.trim()).toBe('');
  });

  it('tells the invitation code of the campaign just imported in green, and opens it', () => {
    const { root, importer, button } = render(info);

    const banner = root.querySelector('.banner.success[role=status]');
    expect(banner?.textContent?.replace(/\s+/g, ' ')).toContain(
      'Imported The Lost Mine as a new campaign, with you as its game master. Players join it with code NEWCODE9.',
    );
    button('Open it now').click();
    expect(importer.open).toHaveBeenCalledWith(info);
  });

  it('stays until put away with ×, and cannot be opened twice at once', () => {
    const { fixture, root, importer, button } = render(info);
    importer.opening.set(true);
    fixture.detectChanges();
    expect(button('Open it now').disabled).toBe(true);

    button('Dismiss').click();
    fixture.detectChanges();

    expect(importer.dismissImported).toHaveBeenCalled();
    expect(root.querySelector('.banner')).toBeNull();
  });
});
