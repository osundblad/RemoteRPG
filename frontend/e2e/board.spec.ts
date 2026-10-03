import { expect, Page, test } from '@playwright/test';

async function boardOf(page: Page) {
  const me = await (await page.request.get('/api/me')).json();
  return (await page.request.get(`/api/sessions/${me.sessionId}/board`)).json();
}

test('GM and player share a board and the player moves their own token', async ({ browser }) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  // GM creates the game.
  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('E2E campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();

  // Player joins through the invite link.
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();
  await expect(gm.getByRole('listitem').filter({ hasText: 'Alice' })).toBeVisible();

  // Players get no GM controls.
  await expect(player.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);

  // GM adds Alice's PC token and an NPC.
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByLabel('Controlled by').selectOption({ label: 'Alice' });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByLabel('Type').selectOption('NPC');
  await gm.getByLabel('Name', { exact: true }).fill('Goblin');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(2);

  // New tokens appear at the centre of the GM's view, which is the same spot on the player's identical viewport.
  // Both tokens start at the same place, the NPC on top; the player can only grab their own PC token.
  const box = (await player.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const before = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Alice');

  await player.mouse.move(cx, cy);
  await player.mouse.down();
  await player.mouse.move(cx + 120, cy + 80, { steps: 12 });
  await player.mouse.up();

  await expect
    .poll(async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Alice').x)
    .toBeGreaterThan(before.x + 50);
  const goblin = (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Goblin');
  expect(goblin.x).toBe(before.x); // the NPC did not move

  // GM draws a line; the player receives it.
  await gm.getByRole('button', { name: 'Draw', exact: true }).click();
  await gm.mouse.move(cx - 200, cy - 150);
  await gm.mouse.down();
  await gm.mouse.move(cx - 100, cy - 100, { steps: 8 });
  await gm.mouse.up();
  await expect.poll(async () => (await boardOf(player)).strokes.length).toBe(1);

  await gm.screenshot({ path: 'test-results/gm-board.png' });
  await player.screenshot({ path: 'test-results/player-board.png' });

  await gmContext.close();
  await playerContext.close();
});
