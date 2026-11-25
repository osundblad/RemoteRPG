import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/** objects.json of an objects zip: its first file, stored without compression. */
function objectsJson(zip: Buffer) {
  expect(zip.readUInt32LE(0)).toBe(0x04034b50);
  const size = zip.readUInt32LE(18);
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  return JSON.parse(zip.subarray(start, start + size).toString('utf8'));
}

test('a building designed with two rooms comes out with its inner wall and door as map walls', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('link', { name: 'Object generator' }).click();
  await page.getByRole('tab', { name: 'Buildings' }).click();
  await page.getByRole('button', { name: 'Design the building' }).click();

  // The plan shows the whole workspace, 32 half squares across; the generated house of 4 by 3 squares lies in the
  // middle of it, from half square 12 to 20 across and 12 to 18 down.
  const plan = page.locator('app-building-designer canvas');
  const box = (await plan.boundingBox())!;
  const at = (x: number, y: number) => ({
    x: box.x + (x * box.width) / 32,
    y: box.y + (y * box.height) / 32,
  });
  const clickAt = async (x: number, y: number) => {
    const p = at(x, y);
    await page.mouse.click(p.x, p.y);
  };

  await page.getByRole('button', { name: 'Inner wall' }).click();
  await clickAt(16, 12);
  await clickAt(16, 18);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Door', exact: true }).click();
  await clickAt(16, 14);
  await clickAt(16, 16);
  await page.getByRole('button', { name: 'Floor', exact: true }).click();
  await page.getByLabel('Floor for rooms').selectOption('c');
  await clickAt(18, 14);
  await expect(
    page.locator('.picture .hint').filter({ hasText: '4 × 3 squares, 2 rooms' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Add to the set' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download zip' }).click();
  const file = await (await downloading).path();
  const json = objectsJson(readFileSync(file!));

  const walls: { x1: number; y1: number; x2: number; y2: number; kind: string }[] =
    json.objects[0].walls;
  // The inner wall runs down the middle (x = 0 from the centre), its door in it.
  const inner = walls.filter((w) => w.x1 === 0 && w.x2 === 0);
  expect(inner.map((w) => w.kind)).toContain('DOOR');
  expect(inner.filter((w) => w.kind === 'WALL').length).toBeGreaterThan(0);
  expect(walls.filter((w) => w.kind === 'WALL').length).toBeGreaterThan(4);
  expect(errors).toEqual([]);
});
