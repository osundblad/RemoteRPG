import { readFileSync } from 'node:fs';
import { expect, Page, test } from '@playwright/test';
import { zip } from '../src/app/objects/zip-writer';
import { boardOf, createGame, dismissGettingStarted, expectConnected, show } from './board-helpers';

/** A PNG of one color, drawn by the browser. */
async function png(
  page: Page,
  width: number,
  height: number,
  color = '#00ff00',
): Promise<Uint8Array> {
  const base64 = await page.evaluate(
    ({ w, h, color }) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [w, h];
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { w: width, h: height, color },
  );
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

/** The files of a ZIP archive as the token maker writes it: stored, one after the other. */
function stored(bytes: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
    const size = bytes.readUInt32LE(at + 18);
    const start = at + 30 + bytes.readUInt16LE(at + 26);
    files.set(bytes.toString('utf8', at + 30, start), bytes.subarray(start, start + size));
    at = start + size;
  }
  return files;
}

/** What the browser sees in a token's file: its width, and the colors at some spots of it. */
function seenIn(page: Page, file: Buffer) {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/webp;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data];
    return {
      width: canvas.width,
      corner: at(2, 2),
      border: at(128, 3),
      middle: at(128, 128),
      side: at(30, 128),
    };
  }, file.toString('base64'));
}

test('tokens are cut out of the pictures of a zip, two of one of them, and downloaded', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('link', { name: 'Token maker' }).click();
  // An example to try the tools on, until pictures are added.
  await expect(page.locator('input.name')).toHaveValue('wizard');
  await expect(page.locator('app-token-preview img').first()).toBeVisible();
  await expect(page.getByText('This one is an example')).toBeVisible();
  const archive = zip([
    { path: 'monsters/goblins.png', data: await png(page, 900, 600) },
    { path: 'monsters/readme.txt', data: new TextEncoder().encode('no picture') },
    { path: 'monsters/orc.png', data: await png(page, 300, 500) },
  ]);
  await page.locator('input[name=tokenPictures]').setInputFiles({
    name: 'monsters.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(archive),
  });
  await expect(page.getByText('1 file could not be read as a picture: readme.txt')).toBeVisible();
  await expect(page.getByText('This one is an example')).toBeHidden();

  // One token, then another beside it, both of the first picture; then one of the second.
  const canvas = page.locator('app-token-editor canvas');
  const box = (await canvas.boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(0, -400);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByText('Kept. Move the picture')).toBeVisible();
  // A click beside a badge does nothing; a double-click centers the spot, which starts another token.
  await page.mouse.click(middle.x + 40, middle.y);
  await expect(page.getByLabel('Name of the token')).toHaveValue('goblins');
  await page.mouse.dblclick(middle.x + 40, middle.y);
  await expect(page.getByLabel('Name of the token')).toHaveValue('goblins 2');
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x - 60, middle.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByLabel('Name of the token')).toHaveValue('goblins 2');
  await page.getByRole('button', { name: 'Done, next image' }).click();
  await expect(page.getByLabel('Name of the token')).toHaveValue('orc');
  // Zoomed out, the picture does not fill the circle: a color of its own does.
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(0, 2000);
  await page.getByRole('button', { name: 'Take a color from the picture' }).click();
  await expect(page.getByText('Click a color in the picture.')).toBeVisible();
  await page.mouse.click(box.x + 5, box.y + 5);
  await expect(page.getByText('No color there.')).toBeVisible();
  await page.mouse.click(middle.x, middle.y);
  await expect(page.getByText(/Color taken: #0[0-3]f[c-f]0[0-3]\./)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Color behind the picture' })).toBeChecked();
  const swatch = (await page.locator('button[name=behindColor]').boundingBox())!;
  expect(swatch.width).toBeGreaterThan(24);
  await canvas.press('Enter');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all (3)' }).click();
  const files = stored(readFileSync((await (await download).path())!));
  expect([...files.keys()]).toEqual(['goblins 1.webp', 'goblins 2.webp', 'orc.webp']);

  // The browser reads each back: 256 pixels across, round, with the gray border over the green picture.
  for (const file of files.values()) {
    const seen = await seenIn(page, file);
    expect(seen.width).toBe(256);
    expect(seen.corner[3]).toBe(0);
    [0x81, 0x83, 0x8a].forEach((part, i) =>
      expect(Math.abs(seen.border[i] - part)).toBeLessThan(25),
    );
    expect(seen.middle[1]).toBeGreaterThan(230);
    expect(seen.middle[0]).toBeLessThan(40);
    expect(seen.side[1]).toBeGreaterThan(230); // of the orc, beside its picture
    expect(seen.side[3]).toBe(255);
  }

  // Another visit, without loading the page anew, starts afresh: its picture is the one shown, not the first one's.
  await page.getByRole('link', { name: 'Home' }).click();
  await page.getByRole('link', { name: 'Token maker' }).click();
  await page.locator('input[name=tokenPictures]').setInputFiles({
    name: 'demon.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await png(page, 300, 300, '#ff0000')),
  });
  const again = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const demon = await seenIn(page, readFileSync((await (await again).path())!));
  expect(demon.middle[0]).toBeGreaterThan(230);
  expect(demon.middle[1]).toBeLessThan(40);
  expect(errors).toEqual([]);
});

test('a token made from the board waits there under Just added', async ({ page: gm }) => {
  await gm.goto('/');
  await createGame(gm, 'Token maker campaign');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New NPC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Orc');

  const link = gm.getByRole('link', { name: 'Token maker' });
  const opening = gm.waitForEvent('popup');
  await link.click();
  const maker = await opening;
  await expect(maker.locator('input.name')).toHaveValue('wizard');
  await maker.locator('input[name=tokenPictures]').setInputFiles({
    name: 'orc.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await png(maker, 300, 300)),
  });
  await expect(maker.getByLabel('Name of the token')).toHaveValue('orc');
  await maker.getByRole('button', { name: 'Done', exact: true }).click();
  await maker.getByRole('button', { name: 'Add to campaign' }).click();
  await expect(maker.locator('app-notice-card')).toContainText('Pick them under Just added');

  // The link goes back to the tab that is open, with its pictures.
  await link.click();
  await expect(maker.getByLabel('Name of the token')).toHaveValue('orc');
  expect(gm.context().pages()).toHaveLength(2);

  // Its Board button closes the tab, and the game is still there.
  const closed = maker.waitForEvent('close');
  const back = maker.getByRole('button', { name: 'Back to the board' });
  await expect(back).toBeEnabled();
  await back.click().catch(() => undefined); // the tab may be gone before the click is over
  await closed;

  await gm.getByRole('list', { name: 'Just added' }).getByRole('button', { name: 'orc' }).click();
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(gm)).tokens[0]?.imageId).toBeTruthy();
});
