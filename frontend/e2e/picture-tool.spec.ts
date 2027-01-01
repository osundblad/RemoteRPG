import { readFileSync } from 'node:fs';
import { expect, Page, test } from '@playwright/test';
import {
  boardOf,
  createGame,
  dismissGettingStarted,
  expectConnected,
  show,
  snapshotOf,
} from './board-helpers';

/**
 * A PNG of four colors, one in each quarter: red, green, blue, and white or, when it is to be see-through, nothing.
 * Some noise on it makes its file as large as a drawn picture's.
 */
async function quarters(page: Page, width: number, height: number, seeThrough = false) {
  const base64 = await page.evaluate(
    ({ w, h, seeThrough }) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [w, h];
      const ctx = canvas.getContext('2d')!;
      ['#ff0000', '#00ff00', '#0000ff', seeThrough ? 'transparent' : '#ffffff'].forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(((i % 2) * w) / 2, (Math.floor(i / 2) * h) / 2, w / 2, h / 2);
      });
      for (let i = 0; i < 20_000; i++) {
        ctx.fillStyle = `rgb(${i % 50} ${i % 70} ${i % 90} / 10%)`;
        ctx.fillRect((i * 37) % (w / 2), (i * 91) % (h / 2), 3, 3);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { w: width, h: height, seeThrough },
  );
  return Buffer.from(base64, 'base64');
}

/** What the browser sees in a file: its size, and the colors at shares of its width and height. */
function seenIn(page: Page, file: Buffer, type: string) {
  return page.evaluate(
    async ({ base64, type }) => {
      const image = new Image();
      image.src = `data:${type};base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      const [w, h] = [image.naturalWidth, image.naturalHeight];
      [canvas.width, canvas.height] = [w, h];
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const at = (x: number, y: number) => [
        ...ctx.getImageData(Math.floor(x * w), Math.floor(y * h), 1, 1).data,
      ];
      return { size: [w, h], topRight: at(0.9, 0.1), bottomRight: at(0.9, 0.9) };
    },
    { base64: file.toString('base64'), type },
  );
}

const add = async (page: Page, name: string, buffer: Buffer) =>
  page.locator('input[name=picture]').setInputFiles({ name, mimeType: 'image/png', buffer });

const download = async (page: Page) => {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const file = await waiting;
  return { name: file.suggestedFilename(), bytes: readFileSync((await file.path())!) };
};

test('a picture is cropped with the mouse, made smaller and downloaded', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('link', { name: 'Picture tool' }).click();
  await expect(page.getByText('Add a map, a portrait or any other picture')).toBeVisible();
  await add(page, 'map.png', await quarters(page, 1600, 1200));
  await expect(page.getByText('Automatic saves it as JPEG.')).toBeVisible();

  // What is shown is the decoded picture: nothing is found at its address any more.
  const shown = page.getByRole('img', { name: 'The picture', exact: true });
  await expect(shown).toBeVisible();
  const found = await shown.evaluate(
    (img: HTMLImageElement) =>
      new Promise((resolve) => {
        const again = new Image();
        again.onload = () => resolve(true);
        again.onerror = () => resolve(false);
        again.src = img.src;
      }),
  );
  expect(found).toBe(false);

  // The left side is pulled to the middle: the right half is left.
  const frame = page.getByRole('group', { name: 'The part that is kept' });
  const box = (await frame.boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 5 + box.width / 2, box.y + box.height / 2 + 30, { steps: 4 });
  await page.mouse.up();
  const width = page.getByRole('spinbutton', { name: 'Width', exact: true });
  await expect(width).toHaveValue(/^(79|80)\d$/);
  await width.fill('800');
  await width.press('Enter');
  // It is moved to the edge by the keyboard, as far as it goes.
  await frame.focus();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Shift+ArrowRight');
  }
  await expect(page.getByRole('spinbutton', { name: 'Left' })).toHaveValue('800');
  await page.getByText('50%', { exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Width, pixels' })).toHaveValue('400');

  const file = await download(page);
  expect(file.name).toBe('map.jpg');
  const seen = await seenIn(page, file.bytes, 'image/jpeg');
  expect(seen.size).toEqual([400, 600]);
  expect(seen.topRight[1]).toBeGreaterThan(230);
  expect(seen.topRight[0]).toBeLessThan(30);
  expect(Math.min(...seen.bottomRight)).toBeGreaterThan(240);

  // The result at its own size, and what it was made of in the same place.
  await page.getByText('Result', { exact: true }).first().click();
  const result = page.getByRole('img', { name: 'The picture as it is saved' });
  expect((await result.boundingBox())!.width).toBe(400);
  await page.getByRole('button', { name: 'Show the original' }).click();
  await expect(result).toBeHidden();
  expect((await page.locator('.result canvas').boundingBox())!.width).toBe(400);
  expect(errors).toEqual([]);
});

test('a see-through picture stays so, square, and leaving asks first', async ({ page }) => {
  await page.goto('/#/picture-tool');
  await add(page, 'ghost.png', await quarters(page, 600, 400, true));
  await expect(page.getByText('as parts of it are see-through')).toBeVisible();
  await page.getByText('Square', { exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Width, pixels' })).toHaveValue('400');

  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByText('Leave without saving the changes?')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  const file = await download(page);
  expect(file.name).toBe('ghost.webp');
  const seen = await seenIn(page, file.bytes, 'image/webp');
  expect(seen.size).toEqual([400, 400]);
  expect(seen.bottomRight[3]).toBe(0);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL(/#\/$/);
});

test('the picture tool shows at an upload once the GM has asked for it, until it is told not to', async ({
  page: gm,
}) => {
  await gm.goto('/');
  await createGame(gm, 'Cropped pictures');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  await gm.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem('rrpg.settings') ?? '{}');
    localStorage.setItem('rrpg.settings', JSON.stringify({ ...kept, pictureToolAtUploads: true }));
  });
  await gm.reload();
  await expectConnected(gm);

  const pictureOf = async (label: string) => {
    const me = await (await gm.request.get('/api/me')).json();
    const token = (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === label);
    return token?.imageId
      ? gm.evaluate(async (url) => {
          const blob = await (await fetch(url)).blob();
          const { width, height } = await createImageBitmap(blob);
          return `${blob.type} ${width}x${height}`;
        }, `/api/sessions/${me.sessionId}/images/${token.imageId}`)
      : null;
  };
  const picture = await quarters(gm, 1000, 1500);
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New NPC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Orc');
  const choose = () =>
    gm
      .getByLabel('Choose token image')
      .setInputFiles({ name: 'orc.png', mimeType: 'image/png', buffer: picture });
  const dialog = gm.getByRole('dialog', { name: 'Crop and resize the picture' });

  // Canceled, no picture is chosen.
  await choose();
  await expect(dialog.getByText('256 × 384')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  await choose();
  await dialog.getByText('Square', { exact: true }).click();
  await dialog.getByText('512', { exact: true }).click();
  await expect(dialog.getByText('512 × 512')).toBeVisible();
  await dialog.getByLabel('Show this at every upload').uncheck();
  await dialog.getByRole('button', { name: 'Use this' }).click();
  await expect(
    gm.locator('app-notice-card').getByText('The picture tool no longer shows at uploads.'),
  ).toBeVisible();
  await gm.getByRole('button', { name: 'Add to board' }).click();
  // As large as chosen, and not made smaller again to the campaign's size.
  await expect.poll(() => pictureOf('Orc')).toBe('image/webp 512x512');
});

test("a GM adds parts of a picture to the campaign from its Pictures page, and the token maker's link keeps the campaign", async ({
  page: gm,
}) => {
  await gm.goto('/');
  await createGame(gm, 'Prepared pictures');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  const notice = gm.locator('app-notice-card');
  const me = await (await gm.request.get('/api/me')).json();
  await gm.goto(`/#/admin/pictures/${me.sessionId}?from=campaign`);
  await gm.getByRole('tab', { name: /^Objects/ }).click();
  await gm.getByRole('link', { name: 'Picture tool' }).click();

  await add(gm, 'chest.png', await quarters(gm, 600, 400));
  await expect(gm.getByLabel('Use it as')).toHaveValue('OBJECT');
  await gm.getByText('Square', { exact: true }).click();
  const addIt = gm.getByRole('button', { name: 'Add to E2E Prepared pictures' });
  await addIt.click();
  await expect(
    notice.getByText('Added chest to the object pictures of E2E Prepared pictures.'),
  ).toBeVisible();

  // Another part of it, as a token: in the campaign's size for them.
  await gm.getByRole('button', { name: 'Whole picture' }).click();
  await gm.getByLabel('Use it as').selectOption('TOKEN');
  await expect(gm.getByRole('spinbutton', { name: 'Height, pixels' })).toHaveValue('256');
  await expect(gm.getByLabel('Name', { exact: true })).toHaveValue('chest 2');
  await gm.getByLabel('Name', { exact: true }).fill('"Old" chest 100% + ä');
  await addIt.click();
  await expect(notice.getByText("Added 'Old' chest 100% + ä to the token pictures")).toBeVisible();

  // Back where it was opened from, at the picture added last; nothing is left to lose.
  await gm.getByRole('link', { name: "Back to the campaign's pictures" }).click();
  await expect(gm.getByRole('tab', { name: /^Tokens/ })).toHaveAttribute('aria-selected', 'true');
  await expect(gm.locator('.card.selected')).toContainText("'Old' chest 100% + ä");
  await expect(gm.locator('.card.selected')).toContainText('384 × 256');
  await gm.getByRole('tab', { name: /^Objects/ }).click();
  await expect(gm.locator('.card').filter({ hasText: 'chest' })).toContainText('400 × 400');

  await gm.goto('/#/tokens');
  // The Pictures page, shown until then, has a link of the same name that opens in this tab.
  await expect(gm.getByRole('heading', { name: 'Token maker', level: 1 })).toBeVisible();
  const opening = gm.waitForEvent('popup');
  await gm.getByRole('link', { name: 'Picture tool' }).click();
  const tool = await opening;
  await add(tool, 'door.png', await quarters(gm, 300, 300));
  await expect(tool.getByRole('button', { name: 'Add to E2E Prepared pictures' })).toBeVisible();
});

test('a GM adds several pictures at once on the Pictures page', async ({ browser }) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'Several pictures');
  await expectConnected(gm);
  const me = await (await gm.request.get('/api/me')).json();
  await gm.goto(`/#/admin/pictures/${me.sessionId}`);
  await gm.getByRole('tab', { name: /^Tokens/ }).click();
  const png = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/png', buffer });
  await gm
    .locator('input[name="pictures"]')
    .setInputFiles([
      png('ogre.png', await quarters(gm, 900, 600, true)),
      png('broken.png', Buffer.from('no picture')),
      png('rat.png', await quarters(gm, 100, 100)),
    ]);
  const notice = gm.locator('app-notice-card').filter({ hasText: 'Added 2 of 3 pictures' });
  await expect(notice).toContainText('to Tokens. 1 was made smaller');
  await expect(notice).toContainText('Not added: broken.png.');
  await expect(gm.locator('.card').filter({ hasText: 'ogre' })).toContainText('384 × 256');
  await expect(gm.locator('.card').filter({ hasText: 'rat' })).toContainText('100 × 100');
});

test('a GM makes a large picture of the campaign smaller, and takes it back', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'Smaller pictures');
  await expectConnected(gm);
  const me = await (await gm.request.get('/api/me')).json();
  // A large picture, as one uploaded before pictures were made smaller by themselves
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New NPC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Ogre');
  await gm.getByLabel('Choose token image').setInputFiles({
    name: 'ogre.png',
    mimeType: 'image/png',
    buffer: await quarters(gm, 900, 600, true),
  });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'Use the original' }).click();
  const shown = async () =>
    (await snapshotOf(gm)).maps[0].tokens.find((t: { label: string }) => t.label === 'Ogre')
      .imageId;
  const sizeOf = (imageId: string) =>
    gm.evaluate(async (url) => {
      const { width, height } = await createImageBitmap(await (await fetch(url)).blob());
      return `${width}x${height}`;
    }, `/api/sessions/${me.sessionId}/images/${imageId}`);
  await expect.poll(async () => sizeOf(await shown())).toBe('900x600');
  const imageId = await shown();

  const pictures = await gm.context().newPage();
  await pictures.goto(`/#/admin/pictures/${me.sessionId}`);
  await pictures.getByRole('tab', { name: /^Tokens/ }).click();
  const large = pictures.locator('.card').filter({ hasText: '900 × 600' });
  await large.getByRole('button', { name: 'ogre', exact: true }).click();
  await pictures.getByRole('button', { name: 'Make smaller', exact: true }).click();
  const notice = pictures.locator('app-notice-card').filter({ hasText: 'ogre made smaller' });
  await expect(notice).toBeVisible();
  await expect(pictures.locator('.card.selected')).toContainText('384 × 256');
  await expect(pictures.locator('.card').filter({ hasText: 'ogre (original)' })).toContainText(
    '900 × 600',
  );
  expect(await sizeOf(await shown())).toBe('384x256');

  await notice.getByRole('button', { name: 'Undo' }).click();
  await expect(pictures.locator('.card.selected')).toContainText('900 × 600');
  await expect(pictures.locator('.card').filter({ hasText: '(original)' })).toHaveCount(0);
  expect(await shown()).toBe(imageId);
});
