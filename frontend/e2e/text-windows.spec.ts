import { expect, Locator, Page, test, WebSocketRoute } from '@playwright/test';
import {
  createGame,
  dismissGettingStarted,
  expectConnected,
  joinAs,
  joinCodeOf,
  pngOf,
  show,
} from './board-helpers';

/** Makes a game and a handout in it, whose window is open. */
async function withHandout(page: Page, name: string): Promise<Locator> {
  await page.goto('/');
  await createGame(page, name);
  await expectConnected(page);
  await dismissGettingStarted(page);
  await show(page, 'Handouts');
  await page.getByRole('button', { name: 'Add handout' }).click();
  return page.locator('app-handout-window app-floating-window');
}

/** Drags a window's bottom right corner. */
async function resize(page: Page, window: Locator, dx: number, dy: number) {
  const box = (await window.boundingBox())!;
  const corner = { x: box.x + box.width - 4, y: box.y + box.height - 4 };
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x + dx / 2, corner.y + dy / 2, { steps: 4 });
  await page.mouse.move(corner.x + dx, corner.y + dy, { steps: 4 });
  await page.mouse.up();
}

test('the GM makes a handout larger for its texts, until it is closed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  const window = await withHandout(page, 'E2E Larger handout');
  const gmText = window.getByLabel('Only for you (GM)');
  const before = (await window.boundingBox())!;
  const textBefore = (await gmText.boundingBox())!;

  await resize(page, window, 200, 250);
  const after = (await window.boundingBox())!;
  expect(after.width).toBeCloseTo(before.width + 200, -1);
  expect(after.height).toBeCloseTo(before.height + 250, -1);
  const textAfter = (await gmText.boundingBox())!;
  expect(textAfter.width).toBeGreaterThan(textBefore.width + 150);
  expect(textAfter.height).toBeGreaterThan(textBefore.height + 50);

  // As small as it goes, its content scrolls
  await resize(page, window, -900, -900);
  const least = (await window.boundingBox())!;
  expect([least.width, least.height]).toEqual([280, 200]);
  await window.getByRole('button', { name: 'Delete handout' }).scrollIntoViewIfNeeded();
  await expect(window.getByRole('button', { name: 'Delete handout' })).toBeInViewport();

  await window.getByRole('button', { name: 'Close handout' }).click();
  await page.getByRole('list', { name: 'Handouts' }).getByText('Handout').click();
  const again = (await window.boundingBox())!;
  expect([again.width, again.height]).toEqual([before.width, before.height]);
});

test('a window dragged past the edge of the browser window comes back into view', async ({
  page,
}) => {
  const window = await withHandout(page, 'E2E Window at the edge');
  const bar = (await window.locator('.titlebar').boundingBox())!;
  await page.mouse.move(bar.x + 60, bar.y + 10);
  await page.mouse.down();
  await page.mouse.move(1100, 300, { steps: 5 });
  await page.mouse.up();
  await resize(page, window, 150, 0);
  await expect
    .poll(async () => {
      const box = (await window.boundingBox())!;
      return box.x + box.width;
    })
    .toBeLessThanOrEqual(1280);
});

test("a player's picture grows with the window of its handout", async ({ browser, page }) => {
  const window = await withHandout(page, 'E2E Larger picture');
  await window
    .locator('input[type=file]')
    .setInputFiles({ name: 'map.png', mimeType: 'image/png', buffer: pngOf(400, 300) });
  await expect(window.getByText('Player preview')).toBeVisible();
  const code = await joinCodeOf(page);
  const player = await (await browser.newContext()).newPage();
  await player.goto(`/#/join/${code}`);
  await joinAs(player, 'Cara');
  await expectConnected(player);
  await window.getByRole('button', { name: 'Open for players' }).click();

  const reader = player.locator('app-handout-window app-floating-window');
  const picture = reader.locator('.picture img');
  await expect(picture).toBeVisible();
  const before = (await picture.boundingBox())!;
  await resize(player, reader, 200, 200);
  const after = (await picture.boundingBox())!;
  expect(after.width).toBeGreaterThan(before.width + 150);
  expect(after.height).toBeGreaterThan(before.height + 150);
  await expect(picture).toHaveCSS('object-fit', 'contain');
  await player.context().close();
});

test('a text sent over a dead connection is the GM’s to save once the board is back', async ({
  page,
}) => {
  const sockets: WebSocketRoute[] = [];
  let silent = false;
  await page.routeWebSocket(/\/ws/, (socket) => {
    const server = socket.connectToServer();
    sockets.push(socket);
    socket.onMessage((message) => silent || server.send(message));
    server.onMessage((message) => silent || socket.send(message));
  });
  const window = await withHandout(page, 'E2E Dead connection');
  const gmText = window.getByLabel('Only for you (GM)');
  await gmText.fill('The duke lies');
  await window.getByLabel('Title (players see it)').fill('Letter');
  await window.getByLabel('Text for players').focus();
  await expect(page.getByRole('list', { name: 'Handouts' })).toContainText('Letter');
  await page.waitForTimeout(1000); // both are saved, and heard back

  silent = true;
  await gmText.fill('The duchess lies');
  await window.getByLabel('Title (players see it)').focus(); // sent, and lost
  await page.waitForTimeout(600);
  silent = false;
  await sockets.at(-1)!.close();

  const bar = window.locator('app-unsaved-text');
  await expect(bar).toContainText('The connection dropped before this was saved');
  await expect(gmText).toHaveValue('The duchess lies');
  await resize(page, window, -900, -900);
  await expect(bar.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('list', { name: 'Handouts' })).toContainText('Not saved');
  await bar.getByRole('button', { name: 'Save' }).click();
  await expect(bar).toHaveCount(0);
  await page.waitForTimeout(600);

  await page.reload();
  await expectConnected(page);
  await show(page, 'Handouts');
  await page.getByRole('list', { name: 'Handouts' }).getByText('Letter').click();
  await expect(gmText).toHaveValue('The duchess lies');
});
