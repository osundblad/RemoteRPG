import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { SaveRun } from './save-run';

describe('SaveRun', () => {
  it('is saving while the save is under way, and then has saved', async () => {
    const run = new SaveRun();
    let finish!: () => void;
    const done = run.run(
      () => new Promise<void>((resolve) => (finish = resolve)),
      'Could not save the stats.',
    );
    expect(run.saving()).toBe(true);
    expect(run.saved()).toBe(false);

    finish();
    expect(await done).toBe(true);
    expect(run.saving()).toBe(false);
    expect(run.saved()).toBe(true);
    expect(run.error()).toBeNull();
  });

  it("says the server's reason when it refuses the save, or else the fallback", async () => {
    const run = new SaveRun();
    const refused = new HttpErrorResponse({
      status: 400,
      error: { message: 'Strength is used by Damage bonus.' },
    });

    expect(await run.run(() => Promise.reject(refused), 'Could not save the stats.')).toBe(false);
    expect(run.error()).toBe('Strength is used by Damage bonus.');
    expect(run.saving()).toBe(false);

    await run.run(() => Promise.reject(new Error('offline')), 'Could not save the stats.');
    expect(run.error()).toBe('Could not save the stats.');
    expect(run.saved()).toBe(false);
  });

  it('says that the draft is kept when the server cannot save now but may in a while', async () => {
    const run = new SaveRun();
    const away = new HttpErrorResponse({
      status: 503,
      error: { message: "The server can't save right now, so nothing was changed." },
    });

    expect(await run.run(() => Promise.reject(away), 'Could not save the stats.')).toBe(false);
    expect(run.error()).toBe(
      "The server can't save right now, so nothing was changed. What you typed is kept on this page.",
    );
  });

  it('clears the last error when saving again, and keeps saved once a save has gone through', async () => {
    const run = new SaveRun();
    await run.run(() => Promise.resolve(), 'Could not save the skills.');
    await run.run(() => Promise.reject(new Error('offline')), 'Could not save the skills.');
    expect(run.saved()).toBe(true);
    expect(run.error()).toBe('Could not save the skills.');

    const again = run.run(() => Promise.resolve(), 'Could not save the skills.');
    expect(run.error()).toBeNull();
    await again;
  });
});
