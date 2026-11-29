import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('a background with a lake drawn on it is rendered in workers and downloaded', async ({
  page,
}) => {
  const errors: string[] = [];
  const workers: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('worker', (w) => workers.push(w.url()));
  await page.goto('/');
  await page.getByRole('link', { name: 'Background generator' }).click();
  await page.getByRole('spinbutton', { name: 'Background width in squares' }).fill('12');
  await page.getByRole('spinbutton', { name: 'Background width in squares' }).blur();
  await page.getByRole('spinbutton', { name: 'Background height in squares' }).fill('10');
  await page.getByRole('spinbutton', { name: 'Background height in squares' }).blur();

  // A lake round three clicks, closed by clicking its first point again.
  const canvas = page.locator('app-background-designer canvas');
  const box = (await canvas.boundingBox())!;
  const clickAt = (fx: number, fy: number) =>
    page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await page.getByRole('button', { name: 'Lake', exact: true }).click();
  await clickAt(0.4, 0.35);
  await clickAt(0.6, 0.35);
  await clickAt(0.5, 0.6);
  await clickAt(0.4, 0.35);
  await expect(page.locator('.features .name')).toHaveText(['Lake']);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^grass(-and-[a-z-]+)?-\d+\.(webp|jpg)$/);
  const bytes = readFileSync((await file.path())!);
  expect(bytes.length).toBeGreaterThan(10_000);
  expect(workers.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
