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
  await expect(player.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0); // a rule
  await expect(player.getByRole('button', { name: 'Erase', exact: true })).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Wall', exact: true })).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Clear all drawings' })).toHaveCount(0);

  // Every section of the right-hand panel can be folded and unfolded on its own.
  const addTokenFold = gm
    .locator('details.fold')
    .filter({ has: gm.locator('summary', { hasText: /^Add token$/ }) });
  await expect(gm.getByRole('button', { name: 'Add to board' })).toBeVisible();
  await addTokenFold.locator('summary').click();
  await expect(gm.getByRole('button', { name: 'Add to board' })).toBeHidden();
  await expect(gm.getByText('Players can move all PC tokens')).toBeVisible(); // other sections unaffected
  await addTokenFold.locator('summary').click();
  await expect(gm.getByRole('button', { name: 'Add to board' })).toBeVisible();

  // The drawing tools in the left menu can be folded away.
  const drawingFold = gm
    .locator('details.fold')
    .filter({ has: gm.locator('summary', { hasText: /^Drawing$/ }) });
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toBeVisible();
  await drawingFold.locator('summary').click();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toBeHidden();
  await drawingFold.locator('summary').click();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toBeVisible();

  // GM adds Alice's PC token and an NPC.
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  // "Controlled by" defaults to the first player, so Alice owns the token without further clicks.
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
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Alice').x,
    )
    .toBeGreaterThan(before.x + 50);
  const goblin = (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Goblin');
  expect(goblin.x).toBe(before.x); // the NPC did not move

  // A PC token nobody controls cannot be moved by a player; the GM can hand it over afterwards.
  await gm.getByLabel('Type').selectOption('PC');
  await gm.getByLabel('Name', { exact: true }).fill('Spare');
  await gm.getByLabel('Controlled by').first().selectOption({ label: 'Nobody (GM only)' });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(3);
  const spare = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Spare');
  expect(spare.ownerParticipantId).toBeNull();

  // GM selects the spare token (topmost at the centre) and hands it to Alice, who can then drag it.
  // The canvas has no DOM to wait on, so give the GM's client a moment to render the new token. Clicking too
  // early would select (and bring to front) the NPC underneath instead.
  await gm.waitForTimeout(500);
  await gm.mouse.click(cx, cy);
  await expect(gm.getByText('Spare (PC)')).toBeVisible();
  await gm.getByLabel('Controlled by').last().selectOption({ label: 'Alice' });
  await expect
    .poll(
      async () =>
        (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Spare')
          .ownerParticipantId,
    )
    .not.toBeNull();
  await player.mouse.move(cx, cy);
  await player.mouse.down();
  await player.mouse.move(cx - 150, cy + 120, { steps: 12 });
  await player.mouse.up();
  await expect
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Spare').x,
    )
    .toBeLessThan(spare.x - 50);

  // With "Players can move all PC tokens" on, a player can also move a PC token nobody gave them.
  await gm.getByLabel('Name', { exact: true }).fill('Free');
  await gm.getByLabel('Controlled by').first().selectOption({ label: 'Nobody (GM only)' });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(4);
  const free = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Free');
  await gm.getByLabel('Players can move all PC tokens').check();
  await expect.poll(async () => (await boardOf(player)).settings.playersMoveAnyPc).toBe(true);
  await player.mouse.move(cx, cy);
  await player.mouse.down();
  await player.mouse.move(cx + 100, cy - 100, { steps: 10 });
  await player.mouse.up();
  await expect
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Free').x,
    )
    .toBeGreaterThan(free.x + 50);

  // Players cannot add tokens until the GM allows it; then the token is theirs automatically.
  await expect(player.getByRole('button', { name: 'Add to board' })).toHaveCount(0);
  await gm.getByLabel('Players can add tokens').check();
  await expect(player.getByRole('button', { name: 'Add to board' })).toBeVisible();
  await player.getByLabel('Name', { exact: true }).fill('Pip');
  await player.getByRole('button', { name: 'Add to board' }).click();
  const alice = await (await player.request.get('/api/me')).json();
  await expect
    .poll(
      async () =>
        (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Pip')
          ?.ownerParticipantId,
    )
    .toBe(alice.participantId);
  const pip = (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Pip');
  expect(pip.type).toBe('PC');

  // GM draws a line; the player receives it.
  await gm.getByRole('button', { name: 'Draw', exact: true }).click();
  await gm.mouse.move(cx - 200, cy - 150);
  await gm.mouse.down();
  await gm.mouse.move(cx - 100, cy - 100, { steps: 8 });
  await gm.mouse.up();
  await expect.poll(async () => (await boardOf(player)).strokes.length).toBe(1);

  // Players can draw too; their drawings are marked as theirs.
  await gm.getByLabel('Players can draw').check();
  await expect(player.getByRole('button', { name: 'Draw', exact: true })).toBeVisible();
  const clearPlayers = player.getByRole('button', { name: 'Clear player drawings' });
  await expect(clearPlayers).toBeDisabled(); // nothing of theirs to clear yet
  await player.getByRole('button', { name: 'Draw', exact: true }).click();
  await player.mouse.move(cx + 100, cy + 150);
  await player.mouse.down();
  await player.mouse.move(cx + 200, cy + 150, { steps: 8 });
  await player.mouse.up();
  await expect.poll(async () => (await boardOf(gm)).strokes.length).toBe(2);
  expect(
    (await boardOf(gm)).strokes.filter((st: { playerDrawn: boolean }) => st.playerDrawn),
  ).toHaveLength(1);
  await expect(clearPlayers).toBeEnabled();

  // Clearing asks for confirmation first; cancelling keeps the drawing.
  await clearPlayers.click();
  await expect(player.getByRole('dialog')).toContainText('Clear player drawings?');
  await player.getByRole('button', { name: 'Cancel' }).click();
  await expect(player.getByRole('dialog')).toHaveCount(0);
  expect((await boardOf(gm)).strokes).toHaveLength(2);

  await clearPlayers.click();
  await player.getByRole('dialog').getByRole('button', { name: 'Clear player drawings' }).click();
  await expect(player.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => (await boardOf(gm)).strokes.length).toBe(1); // the GM's line stays
  await expect(clearPlayers).toBeDisabled();

  // The GM can clear everything, also after a confirmation.
  const clearAll = gm.getByRole('button', { name: 'Clear all drawings' });
  await expect(clearAll).toBeEnabled();
  await clearAll.click();
  await gm.getByRole('dialog').getByRole('button', { name: 'Clear all' }).click();
  await expect(gm.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => (await boardOf(player)).strokes.length).toBe(0);
  await expect(clearAll).toBeDisabled();

  await gm.screenshot({ path: 'test-results/gm-board.png' });
  await player.screenshot({ path: 'test-results/player-board.png' });

  await gmContext.close();
  await playerContext.close();
});

test('players cannot uncover the map by walking around; the GM decides when fog is recalculated', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('Fog campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();
  await expect(gm.getByRole('listitem').filter({ hasText: 'Alice' })).toBeVisible();

  // Alice's PC and a goblin start in the middle of the board.
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByLabel('Type').selectOption('NPC');
  await gm.getByLabel('Name', { exact: true }).fill('Goblin');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(2);

  // The GM drags the goblin (topmost) well out of Alice's sight.
  const box = (await player.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await gm.waitForTimeout(500);
  await gm.mouse.move(cx, cy);
  await gm.mouse.down();
  await gm.mouse.move(cx + 300, cy, { steps: 12 });
  await gm.mouse.up();
  await expect
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Goblin').x,
    )
    .toBeGreaterThan(1500);

  // Fog on: the goblin disappears for the player, but not for the GM.
  await expect(gm.getByRole('button', { name: 'Update fog' })).toBeDisabled();
  await gm.getByLabel('Fog of war', { exact: true }).check();
  await expect(gm.getByRole('button', { name: 'Update fog' })).toBeEnabled();
  await expect
    .poll(async () => (await boardOf(player)).tokens.map((t: { label: string }) => t.label))
    .toEqual(['Alice']);
  expect((await boardOf(gm)).tokens).toHaveLength(2);
  const hiddenFog = (await boardOf(player)).fog;
  expect(hiddenFog).not.toBeNull();
  expect((await boardOf(player)).walls).toEqual([]);

  // Alice walks right up to the goblin. Auto recalculation is off, so she learns nothing.
  await player.mouse.move(cx, cy);
  await player.mouse.down();
  await player.mouse.move(cx + 300, cy, { steps: 12 });
  await player.mouse.up();
  await expect
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Alice').x,
    )
    .toBeGreaterThan(1500);
  await player.waitForTimeout(500);
  const afterWalk = await boardOf(player);
  expect(afterWalk.tokens.map((t: { label: string }) => t.label)).toEqual(['Alice']);
  expect(afterWalk.fog).toEqual(hiddenFog);

  // The GM presses the button and the goblin appears, live, for the player.
  await gm.getByRole('button', { name: 'Update fog' }).click();
  await expect
    .poll(async () => (await boardOf(player)).tokens.map((t: { label: string }) => t.label).sort())
    .toEqual(['Alice', 'Goblin']);
  expect((await boardOf(player)).fog.visible).not.toEqual(hiddenFog.visible);

  await gm.screenshot({ path: 'test-results/fog-gm.png' });
  await player.screenshot({ path: 'test-results/fog-player.png' });
  await gmContext.close();
  await playerContext.close();
});
