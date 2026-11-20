import { deflateSync } from 'node:zlib';
import { expect, Page, test } from '@playwright/test';

/** A plain PNG of the given size, made on the spot so the tests need no fixture files. */
function pngOf(width: number, height: number) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return c >>> 0;
  });
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const b of bytes) {
      c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 200)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** What the server tells this participant, with everything on the board. */
async function snapshotOf(page: Page) {
  const me = await (await page.request.get('/api/me')).json();
  return (await page.request.get(`/api/sessions/${me.sessionId}/board`)).json();
}

/** Shows a section of the tools on the left or the side panel on the right, unless it is shown already. */
async function show(page: Page, section: string) {
  const icon = page.getByRole('button', { name: `${section} section`, exact: true });
  if ((await icon.getAttribute('aria-pressed')) !== 'true') {
    await icon.click();
  }
}

/** The snapshot flattened to the first map, which is the one every campaign starts with. */
async function boardOf(page: Page) {
  const snapshot = await snapshotOf(page);
  const { tokens, strokes, walls, fog } = snapshot.maps[0];
  return { ...snapshot, tokens, strokes, walls, fog };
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
  await show(gm, 'People');
  await expect(gm.getByRole('listitem').filter({ hasText: 'Alice' })).toBeVisible();

  // New campaigns let players move any PC, add tokens and draw; the GM takes that away to show each rule.
  await show(gm, 'Rules');
  await gm.getByLabel('Players can move all PC tokens').uncheck();
  await gm.getByLabel('Players can add tokens').uncheck();
  await gm.getByLabel('Players can draw').uncheck();
  await expect
    .poll(async () => (await boardOf(player)).settings)
    .toMatchObject({ playersMoveAnyPc: false, playersAddTokens: false, playersDraw: false });

  // Players get no GM controls.
  await expect(player.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0); // a rule
  await expect(player.getByRole('button', { name: 'Erase drawings', exact: true })).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Wall', exact: true })).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Clear all drawings' })).toHaveCount(0);

  // The right-hand panel shows one section at a time, picked with the icons on its edge.
  const tokensIcon = gm.getByRole('button', { name: 'PCs/NPCs section' });
  await tokensIcon.click();
  await expect(tokensIcon).toHaveAttribute('aria-pressed', 'true');
  await expect(gm.getByLabel('Players can move all PC tokens')).toHaveCount(0);
  // The add form stays out of the way until a New button opens it; pressing that button again closes it.
  await expect(gm.getByRole('button', { name: 'Add to board' })).toHaveCount(0);
  await gm.getByRole('button', { name: 'New PC' }).click();
  await expect(gm.getByRole('button', { name: 'Add to board' })).toBeVisible();
  await gm.getByRole('button', { name: 'New PC' }).click();
  await expect(gm.getByRole('button', { name: 'Add to board' })).toHaveCount(0);
  await gm.getByRole('button', { name: 'New PC' }).click();
  // Clicking the icon of the section shown hides the panel; the form is still there when it comes back.
  await tokensIcon.click();
  await expect(tokensIcon).toHaveAttribute('aria-pressed', 'false');
  await expect(gm.getByRole('button', { name: 'Add to board' })).toHaveCount(0);
  await tokensIcon.click();
  await expect(gm.getByRole('button', { name: 'Add to board' })).toBeVisible();

  // The icons can be put in another order by dragging them, and the order is remembered.
  const peopleIcon = gm.getByRole('button', { name: 'People section' });
  const top = async (icon: typeof peopleIcon) => (await icon.boundingBox())!.y;
  expect(await top(tokensIcon)).toBeGreaterThan(await top(peopleIcon));
  await tokensIcon.dragTo(peopleIcon, { targetPosition: { x: 10, y: 2 } });
  await expect.poll(async () => (await top(tokensIcon)) < (await top(peopleIcon))).toBe(true);
  await gm.reload();
  await expect(gm.getByText('Connected')).toBeVisible();
  await expect.poll(async () => (await top(tokensIcon)) < (await top(peopleIcon))).toBe(true);
  await expect(tokensIcon).toHaveAttribute('aria-pressed', 'true'); // the section shown is remembered too
  await tokensIcon.press('Alt+ArrowDown');
  await expect.poll(async () => (await top(tokensIcon)) > (await top(peopleIcon))).toBe(true);

  // The tools on the left work the same way: Play comes first, the drawing tools are under Draw.
  const drawIcon = gm.getByRole('button', { name: 'Draw section' });
  await expect(gm.getByRole('button', { name: 'Move', exact: true })).toBeVisible();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
  await drawIcon.click();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toBeVisible();
  await expect(gm.getByRole('button', { name: 'Move', exact: true })).toHaveCount(0);
  await drawIcon.click();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
  await show(gm, 'Play');

  // GM adds Alice's PC token and an NPC (the reload above closed the add form).
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  // "Controlled by" defaults to the first player, so Alice owns the token without further clicks.
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByLabel('Type').selectOption('NPC');
  await gm.getByLabel('Name', { exact: true }).fill('Goblin');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  // New NPCs are the GM's secret until revealed.
  await expect(gm.getByRole('list', { name: 'NPCs' }).getByRole('listitem')).toHaveCount(1);
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  await expect(player.getByRole('list', { name: 'NPCs' })).toHaveCount(0);
  await gm.getByRole('button', { name: 'Reveal Goblin' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(2);
  await expect(player.getByRole('list', { name: 'NPCs' }).getByRole('listitem')).toHaveText(
    /Goblin/,
  );

  // New tokens appear at the centre of the GM's view, which is the same spot on the player's identical viewport.
  // Both tokens start at the same place, the NPC on top; the player can only grab their own PC token.
  const box = (await player.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  // The GM has a tab bar above the board that the player may not have, so the centres differ.
  const gmBox = (await gm.locator('.canvas canvas').boundingBox())!;
  const gx = gmBox.x + gmBox.width / 2;
  const gy = gmBox.y + gmBox.height / 2;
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
  await gm.getByLabel('Controlled by').selectOption({ label: 'Nobody (GM only)' });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(3);
  const spare = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Spare');
  expect(spare.ownerParticipantId).toBeNull();

  // GM selects the spare token (topmost at the centre) and hands it to Alice, who can then drag it.
  // The canvas has no DOM to wait on, so give the GM's client a moment to render the new token. Clicking too
  // early would select (and bring to front) the NPC underneath instead.
  await gm.waitForTimeout(500);
  await gm.mouse.click(gx, gy);
  await expect(gm.getByText('Spare (PC)')).toBeVisible();
  await gm.getByRole('button', { name: 'Edit Spare' }).click();
  await gm.getByLabel('Controlled by').selectOption({ label: 'Alice' });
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
  // Selecting the spare token closed the add form; New PC opens it again.
  await gm.getByRole('button', { name: 'New PC' }).click();
  await expect(gm.getByLabel('Type')).toBeVisible();
  await gm.getByLabel('Name', { exact: true }).fill('Free');
  await gm.getByLabel('Controlled by').selectOption({ label: 'Nobody (GM only)' });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(4);
  const free = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Free');
  await show(gm, 'Rules');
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
  await expect(player.getByRole('button', { name: 'New PC' })).toHaveCount(0);
  await gm.getByLabel('Players can add tokens').check();
  await player.getByRole('button', { name: 'New PC' }).click();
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
  await show(gm, 'Draw');
  await gm.getByRole('button', { name: 'Draw', exact: true }).click();
  await gm.mouse.move(gx - 200, gy - 150);
  await gm.mouse.down();
  await gm.mouse.move(gx - 100, gy - 100, { steps: 8 });
  await gm.mouse.up();
  await expect.poll(async () => (await boardOf(player)).strokes.length).toBe(1);

  // Players can draw too; their drawings are marked as theirs.
  await gm.getByLabel('Players can draw').check();
  await show(player, 'Draw');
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

  // Players can erase what players drew, with the Erase tool; the GM's line is not theirs to erase.
  const drawLine = async () => {
    await player.getByRole('button', { name: 'Draw', exact: true }).click();
    await player.mouse.move(cx + 100, cy + 150);
    await player.mouse.down();
    await player.mouse.move(cx + 200, cy + 150, { steps: 8 });
    await player.mouse.up();
  };
  await player.getByRole('button', { name: 'Erase drawings', exact: true }).click();
  await player.mouse.move(cx + 150, cy + 150);
  await player.mouse.down();
  await player.mouse.move(cx + 160, cy + 150, { steps: 3 });
  await player.mouse.up();
  await expect.poll(async () => (await boardOf(gm)).strokes.length).toBe(1);
  expect((await boardOf(gm)).strokes[0].playerDrawn).toBe(false); // only the GM's line is left
  await drawLine();
  await expect.poll(async () => (await boardOf(gm)).strokes.length).toBe(2);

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
  await show(gm, 'People');
  await expect(gm.getByRole('listitem').filter({ hasText: 'Alice' })).toBeVisible();

  // Alice's PC and a goblin start in the middle of the board.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByLabel('Type').selectOption('NPC');
  await gm.getByLabel('Name', { exact: true }).fill('Goblin');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'Reveal Goblin' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(2);

  // The GM drags the goblin (topmost) well out of Alice's sight.
  const box = (await player.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  // The GM has a tab bar above the board that the player may not have, so the centres differ.
  const gmBox = (await gm.locator('.canvas canvas').boundingBox())!;
  const gx = gmBox.x + gmBox.width / 2;
  const gy = gmBox.y + gmBox.height / 2;
  await gm.waitForTimeout(500);
  await gm.mouse.move(gx, gy);
  await gm.mouse.down();
  await gm.mouse.move(gx + 300, gy, { steps: 12 });
  await gm.mouse.up();
  await expect
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Goblin').x,
    )
    .toBeGreaterThan(1500);

  // Vision only matters under fog, so it is offered only once fog is on.
  await gm.mouse.click(gx, gy);
  await expect(gm.getByText('Alice (PC)')).toBeVisible();
  await expect(gm.getByLabel('Vision (squares)')).toHaveCount(0);
  await gm.mouse.click(gmBox.x + 20, gmBox.y + 20);

  // Fog on: the goblin disappears for the player, but not for the GM.
  await expect(gm.getByRole('button', { name: 'Update FoW' })).toHaveCount(0);
  await show(gm, 'Rules');
  await gm.getByLabel('Fog of war', { exact: true }).check();
  await expect(gm.getByRole('button', { name: 'Update FoW' })).toBeVisible();
  await expect.poll(async () => (await boardOf(player)).fog).not.toBeNull();
  const blindFog = (await boardOf(player)).fog;

  // New PCs see nothing until the GM turns their vision on; Alice is the token left in the middle. Selecting her
  // brings up the PCs/NPCs section again.
  await gm.mouse.click(gx, gy);
  await expect(gm.getByText('Alice (PC)')).toBeVisible();
  await gm.getByRole('button', { name: 'Edit Alice' }).click();
  await gm.getByRole('button', { name: 'Activate vision (6 squares)' }).click();
  await expect
    .poll(
      async () =>
        (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Alice').visionRadius,
    )
    .toBe(6);
  await gm.mouse.click(gmBox.x + 20, gmBox.y + 20);
  await gm.getByRole('button', { name: 'Update FoW' }).click();
  await expect.poll(async () => (await boardOf(player)).fog.visible).not.toEqual(blindFog.visible);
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
  await gm.getByRole('button', { name: 'Update FoW' }).click();
  await expect
    .poll(async () => (await boardOf(player)).tokens.map((t: { label: string }) => t.label).sort())
    .toEqual(['Alice', 'Goblin']);
  expect((await boardOf(player)).fog.visible).not.toEqual(hiddenFog.visible);

  await gm.screenshot({ path: 'test-results/fog-gm.png' });
  await player.screenshot({ path: 'test-results/fog-player.png' });
  await gmContext.close();
  await playerContext.close();
});

test('the GM reveals maps to the players one by one with the checkbox on the tabs', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('Map campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();

  // A new campaign has one map, which the player sees without any tabs to choose from.
  await expect(gm.getByRole('tab')).toHaveText(['Map 1']);
  await expect(player.getByRole('tab')).toHaveCount(0);

  // The GM adds a second map, which starts hidden, and puts a dragon on it.
  await gm.getByRole('button', { name: 'Add map' }).click();
  await expect(gm.getByRole('tab')).toHaveText(['Map 1', 'Map 2']);
  await expect(gm.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(gm.getByLabel('Show Map 2 to players')).not.toBeChecked();
  await gm.getByRole('button', { name: 'New NPC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Dragon');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'Reveal Dragon' }).click();
  await expect
    .poll(async () => (await snapshotOf(gm)).maps[1].tokens.map((t: { label: string }) => t.label))
    .toEqual(['Dragon']);

  // The players know nothing about it: not in the tabs, not from the server.
  await expect(player.getByRole('tab')).toHaveCount(0);
  expect((await snapshotOf(player)).maps).toHaveLength(1);

  // Revealing shows it, with its dragon, live.
  await gm.getByLabel('Show Map 2 to players').check();
  await expect(player.getByRole('tab')).toHaveText(['Map 1', 'Map 2']);
  await player.getByRole('tab', { name: 'Map 2' }).click();
  await expect(player.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  const shown = (await snapshotOf(player)).maps;
  expect(shown).toHaveLength(2);
  expect(shown[1].tokens.map((t: { label: string }) => t.label)).toEqual(['Dragon']);

  // The two maps do not share tokens.
  expect((await snapshotOf(gm)).maps[0].tokens).toEqual([]);

  // Renaming reaches the players.
  await gm.getByRole('tab', { name: 'Map 2' }).dblclick();
  await gm.getByLabel('Name of Map 2').fill('Dragon lair');
  await gm.getByLabel('Name of Map 2').press('Enter');
  await expect(player.getByRole('tab')).toHaveText(['Map 1', 'Dragon lair']);

  // The GM moves a tab by dragging it onto another one; the new order reaches the players and stays.
  await gm
    .getByRole('tab', { name: 'Dragon lair' })
    .dragTo(gm.getByRole('tab', { name: 'Map 1' }), { targetPosition: { x: 3, y: 5 } });
  await expect(gm.getByRole('tab')).toHaveText(['Dragon lair', 'Map 1']);
  await expect(player.getByRole('tab')).toHaveText(['Dragon lair', 'Map 1']);
  await player.reload();
  await expect(player.getByRole('tab')).toHaveText(['Dragon lair', 'Map 1']);
  // Alt and the arrow keys move the focused tab, too.
  await gm.getByRole('tab', { name: 'Dragon lair' }).press('Alt+ArrowRight');
  await expect(gm.getByRole('tab')).toHaveText(['Map 1', 'Dragon lair']);
  await expect(player.getByRole('tab')).toHaveText(['Map 1', 'Dragon lair']);
  await expect(gm.getByRole('tab', { name: 'Dragon lair' })).toBeFocused();

  // Hiding the map takes it away from the player looking at it, who lands on the other map.
  await gm.getByLabel('Show Dragon lair to players').uncheck();
  await expect(player.getByRole('tab')).toHaveCount(0);
  expect((await snapshotOf(player)).maps).toHaveLength(1);
  expect((await snapshotOf(gm)).maps[1].tokens).toHaveLength(1); // nothing was deleted

  // Deleting a map asks first.
  await gm.getByRole('button', { name: 'Delete map Dragon lair' }).click();
  await gm.getByRole('button', { name: 'Cancel' }).click();
  await expect(gm.getByRole('tab')).toHaveCount(2);
  await gm.getByRole('button', { name: 'Delete map Dragon lair' }).click();
  await gm.getByRole('button', { name: 'Delete map', exact: true }).click();
  await expect(gm.getByRole('tab')).toHaveText(['Map 1']);
  await expect(gm.getByRole('button', { name: /^Delete / })).toHaveCount(0); // the last map stays

  await gm.screenshot({ path: 'test-results/maps-gm.png' });
  await gmContext.close();
  await playerContext.close();
});

test('a player gets their own characters back after leaving, and on a new device through the GM', async ({
  browser,
}) => {
  const gmContext = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();
  const meOf = async (page: Page) => (await page.request.get('/api/me')).json();

  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('Rejoin campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();
  await show(gm, 'People');
  await expect(gm.getByRole('listitem').filter({ hasText: 'Alice' })).toBeVisible();
  const alice = await meOf(player);

  // The GM gives Alice a PC ("Controlled by" defaults to the first player).
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Aria');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  expect((await boardOf(player)).tokens[0].ownerParticipantId).toBe(alice.participantId);

  // Alice leaves and joins again from the same browser with just the code: the form remembers her.
  await player.getByRole('button', { name: 'Leave' }).click();
  await expect(player.getByRole('heading', { name: 'Join a game' })).toBeVisible();
  await player.getByLabel('Join code').fill(joinCode);
  await expect(player.getByText('Welcome back!')).toBeVisible();
  await expect(player.getByLabel('Your name').last()).toHaveValue('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();
  expect((await meOf(player)).participantId).toBe(alice.participantId);
  expect((await boardOf(player)).tokens[0].ownerParticipantId).toBe(alice.participantId);

  // A different code is a different game: nothing is offered.
  await player.getByRole('button', { name: 'Leave' }).click();
  await player.getByLabel('Join code').fill('NOSUCHGM');
  await expect(player.getByText('Welcome back!')).toHaveCount(0);

  // New device: the GM copies Alice's personal link and she opens it with empty browser storage.
  await show(gm, 'People');
  await gm.getByRole('button', { name: 'link for Alice' }).click();
  await expect(gm.getByRole('button', { name: 'link for Alice' })).toHaveText('Copied');
  const link = await gm.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain(`/#/join/${joinCode}?key=`);
  await expect(gm.getByRole('button', { name: 'link for Gwen' })).toBeVisible(); // the GM's own link

  const phoneContext = await browser.newContext();
  const phone = await phoneContext.newPage();
  await phone.goto(link);
  await expect(phone.getByLabel('Your name').last()).toHaveValue('Alice');
  await phone.getByRole('button', { name: /Join as player/ }).click();
  await expect(phone.getByText('Connected')).toBeVisible();
  expect((await meOf(phone)).participantId).toBe(alice.participantId);
  expect((await boardOf(phone)).tokens[0].ownerParticipantId).toBe(alice.participantId);
  expect((await boardOf(gm)).participants).toHaveLength(2); // Gwen and Alice, nobody twice

  // Players only get a link for themselves.
  await show(phone, 'People');
  await expect(phone.getByRole('button', { name: /^link for/ })).toHaveText(['link']);
  await expect(phone.getByRole('button', { name: 'link for Alice' })).toBeVisible();

  await gmContext.close();
  await playerContext.close();
  await phoneContext.close();
});

test('the GM chooses the size of the board of each map', async ({ browser }) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('Size campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();

  await show(gm, 'Map');
  const width = gm.getByLabel('Board width in squares');
  const height = gm.getByLabel('Board height in squares');
  const apply = gm.getByRole('button', { name: 'Set board size' });
  await expect(width).toHaveValue('30');
  await expect(height).toHaveValue('20');
  await expect(apply).toBeDisabled();
  expect((await snapshotOf(player)).maps[0]).toMatchObject({ worldWidth: 2100, worldHeight: 1400 });

  // Out of range values cannot be sent, and the board cannot shrink.
  await width.fill('500');
  await expect(apply).toBeDisabled();
  await width.fill('29');
  await expect(apply).toBeDisabled();
  await expect(
    gm.getByText('Set board size can only grow the board; Fit to content also shrinks it.'),
  ).toBeVisible();

  // By default the centre stays in place and the board grows on all sides; an odd number of new squares puts the
  // extra one at the bottom. The corner moves, not the content.
  await width.fill('40');
  await height.fill('25');
  await apply.click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].worldWidth, { timeout: 5000 })
    .toBe(2800);
  expect((await snapshotOf(player)).maps[0]).toMatchObject({
    worldHeight: 1750,
    originX: -350,
    originY: -140,
  });
  await expect(apply).toBeDisabled(); // nothing left to apply

  // Anchored at the top left, the board grows right and down only.
  await gm.getByRole('button', { name: 'Keep top left in place' }).click();
  await width.fill('43');
  await apply.click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].worldWidth, { timeout: 5000 })
    .toBe(3010);
  expect((await snapshotOf(player)).maps[0]).toMatchObject({ originX: -350, originY: -140 });
  await expect(width).toHaveValue('43');

  // The size belongs to the map: a new map starts at the default size, and the old one keeps its own.
  await gm.getByRole('button', { name: 'Add map' }).click();
  await expect(gm.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(width).toHaveValue('30');
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await expect(width).toHaveValue('43');
  await expect(height).toHaveValue('25');

  // Players cannot change it.
  await expect(player.getByRole('button', { name: 'Set board size' })).toHaveCount(0);

  // The picture can be scaled against the grid. Without a picture there is nothing to scale.
  const scale = gm.getByRole('slider', { name: /^Image scale/ });
  await expect(scale).toBeDisabled();
  await gm
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'map.png',
      mimeType: 'image/png',
      buffer: pngOf(400, 300),
    });
  await expect(scale).toBeEnabled();
  await expect(scale).toHaveValue('100');
  expect((await snapshotOf(player)).maps[0]).toMatchObject({ imageScale: 1, worldWidth: 400 });
  await scale.fill('150');
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageScale, { timeout: 5000 })
    .toBe(1.5);
  await expect(gm.getByText('Image scale: 150%')).toBeVisible();
  await gm.getByRole('button', { name: 'Reset image scale' }).click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageScale, { timeout: 5000 })
    .toBe(1);
  await scale.fill('50');
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageScale, { timeout: 5000 })
    .toBe(0.5);
  await expect(player.getByRole('slider', { name: /^Image scale/ })).toHaveCount(0);

  // The picture can also be moved on the board, so its squares can be put exactly on the grid.
  const offsetX = gm.getByLabel('Image X offset');
  const offsetY = gm.getByLabel('Image Y offset');
  await expect(offsetX).toHaveValue('0');
  expect((await snapshotOf(player)).maps[0]).toMatchObject({ imageOffsetX: 0, imageOffsetY: 0 });
  await offsetX.fill('140');
  await offsetY.fill('-70');
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageOffsetY, { timeout: 5000 })
    .toBe(-70);
  expect((await snapshotOf(player)).maps[0]).toMatchObject({
    imageOffsetX: 140,
    imageOffsetY: -70,
  });
  await gm.getByRole('button', { name: 'Reset image position' }).click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageOffsetX, { timeout: 5000 })
    .toBe(0);
  expect((await snapshotOf(player)).maps[0].imageOffsetY).toBe(0);
  await expect(player.getByLabel('Image X offset')).toHaveCount(0);

  // Fit to content fits the board to the picture by whole squares: it grows on the sides where the picture sticks out
  // and removes empty edge rows and columns. The picture is 400 x 300 at 50%, so 200 x 150 on the 400 x 300 board.
  // Moved 100 px left it sticks out 2 squares (rounded up) past the left edge; on the right 4 whole squares (280 px)
  // are empty and at the bottom 2 (140 px).
  const fit = gm.getByRole('button', { name: 'Fit to content' });
  await offsetX.fill('-100');
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageOffsetX, { timeout: 5000 })
    .toBe(-100);
  await fit.click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].originX, { timeout: 5000 })
    .toBe(-140);
  expect((await snapshotOf(player)).maps[0]).toMatchObject({
    worldWidth: 260,
    originY: 0,
    worldHeight: 160,
  });
  await fit.click();
  await expect(gm.getByText('The board already fits the content.')).toBeVisible();
  await expect(player.getByRole('button', { name: 'Fit to content' })).toHaveCount(0);

  // The grid over the map is on, and the GM can switch it off per map for everybody.
  const grid = gm.getByLabel('Overlay grid');
  await expect(grid).toBeChecked();
  expect((await snapshotOf(player)).maps[0].showGrid).toBe(true);
  await grid.uncheck();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].showGrid, { timeout: 5000 })
    .toBe(false);
  await gm.getByRole('tab', { name: 'Map 2' }).click();
  await expect(grid).toBeChecked();
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await expect(grid).not.toBeChecked();
  await expect(player.getByLabel('Overlay grid')).toHaveCount(0);
  await grid.check();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].showGrid, { timeout: 5000 })
    .toBe(true);

  // The grid color is chosen per map and reaches the players.
  const gridColor = gm.getByLabel('Grid color');
  await expect(gridColor).toHaveAttribute('data-color', '#ffffff');
  expect((await snapshotOf(player)).maps[0].gridColor).toBe('#ffffff');
  await gridColor.click();
  await gm.getByLabel('Hex color').fill('#ff8800');
  await gm.getByLabel('Hex color').press('Enter');
  await expect(gm.getByLabel('Hex color')).toHaveCount(0);
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].gridColor, { timeout: 5000 })
    .toBe('#ff8800');
  await gm.getByRole('tab', { name: 'Map 2' }).click();
  await expect(gridColor).toHaveAttribute('data-color', '#ffffff');
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await expect(gridColor).toHaveAttribute('data-color', '#ff8800');

  // Escape closes the picker, and one click opens it again.
  await gridColor.click();
  await expect(gm.getByLabel('Hex color')).toBeVisible();
  await gm.keyboard.press('Escape');
  await expect(gm.getByLabel('Hex color')).toHaveCount(0);
  await gridColor.click();
  await expect(gm.getByLabel('Hex color')).toBeVisible();
  await gm.keyboard.press('Escape');

  // How strongly the grid shows is also chosen per map, and is half by default.
  const gridOpacity = gm.getByLabel('Grid opacity');
  await expect(gridOpacity).toHaveValue('50');
  expect((await snapshotOf(player)).maps[0].gridOpacity).toBe(0.5);
  await gridOpacity.fill('20');
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].gridOpacity, { timeout: 5000 })
    .toBe(0.2);
  await gm.getByRole('tab', { name: 'Map 2' }).click();
  await expect(gridOpacity).toHaveValue('50');
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await expect(gridOpacity).toHaveValue('20');

  await gmContext.close();
  await playerContext.close();
});

test('the GM batch-adds NPCs by range, edits a token, and copies tokens between maps', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('Token campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();

  // A name like "Orc [2-4]" adds one NPC per number in the range.
  await gm.getByRole('button', { name: 'New NPC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Orc [2-4]');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(gm)).tokens.length).toBe(3);
  const orcNames = (await boardOf(gm)).tokens.map((t: { label: string }) => t.label).sort();
  expect(orcNames).toEqual(['Orc 2', 'Orc 3', 'Orc 4']);

  // Selecting an orc in the Tokens list only shows it; its edit button opens the editor, where the GM gives it a name
  // and a Markdown description.
  await expect(gm.getByRole('list', { name: 'NPCs' }).getByRole('listitem')).toHaveCount(3);
  await gm.getByRole('button', { name: 'Select Orc 2' }).click();
  await expect(gm.locator('app-selected-token-panel')).toContainText('No description.');
  await expect(gm.getByLabel('Name', { exact: true })).toHaveCount(0);
  await gm.getByRole('button', { name: 'Edit Orc 2' }).click();
  await expect(gm.getByText('Edit Orc 2 (NPC)')).toBeVisible();
  await gm.getByLabel('Name', { exact: true }).fill('Orc boss');
  await gm.getByLabel('Name', { exact: true }).blur();
  await gm.getByLabel('Description').fill('Hates the **party**');
  await gm.getByLabel('Description').blur();
  await expect
    .poll(
      async () =>
        (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Orc boss')
          ?.description,
      { timeout: 5000 },
    )
    .toBe('Hates the **party**');
  await gm.getByRole('button', { name: 'Done' }).click();
  await expect(gm.locator('app-selected-token-panel strong')).toHaveText('party');

  // Once revealed (fog is off on the first map) the player sees the token and its description, formatted, both when
  // selecting it and when hovering it in the list, with who controls it after its name. It is not theirs to edit.
  await gm.getByRole('button', { name: 'Reveal Orc boss' }).click();
  await expect
    .poll(async () => (await boardOf(player)).tokens.map((t: { label: string }) => t.label))
    .toEqual(['Orc boss']);
  await player.getByRole('button', { name: 'Select Orc boss' }).click();
  await expect(player.locator('app-selected-token-panel strong')).toHaveText('party');
  await expect(player.getByRole('button', { name: 'Edit Orc boss' })).toHaveCount(0);
  await player.getByRole('button', { name: 'Select Orc boss' }).hover();
  await expect(player.getByRole('tooltip').filter({ hasText: 'Hates the party' })).toBeVisible();
  await expect(player.getByRole('tooltip').filter({ hasText: 'Orc boss[GM]' })).toBeVisible();

  // On a second map, the GM copies the orcs over from the first one. With a single map there was nothing to copy.
  await expect(gm.getByRole('button', { name: 'Copy from map' })).toBeDisabled();
  await gm.getByRole('button', { name: 'Add map' }).click();
  await expect(gm.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  await gm.getByRole('button', { name: 'Copy from map' }).click();
  await expect(gm.getByText('Copy from other maps', { exact: true })).toBeVisible();
  await expect(gm.getByRole('button', { name: 'Add to board' })).toHaveCount(0);
  // The renamed orc (which used to be "Orc 2") and one plain orc are copied over.
  await gm.getByRole('checkbox', { name: /Orc boss/ }).check();
  await gm.getByRole('checkbox', { name: /Orc 3/ }).check();
  await gm.getByRole('button', { name: 'Copy to this map' }).click();
  await expect
    .poll(async () => (await snapshotOf(gm)).maps[1].tokens.length, { timeout: 5000 })
    .toBe(2);
  const copied = (await snapshotOf(gm)).maps[1].tokens
    .map((t: { label: string }) => t.label)
    .sort();
  expect(copied).toEqual(['Orc 3', 'Orc boss']);
  // The copied boss keeps its description.
  const copiedBoss = (await snapshotOf(gm)).maps[1].tokens.find(
    (t: { label: string }) => t.label === 'Orc boss',
  );
  expect(copiedBoss.description).toBe('Hates the **party**');

  // Those two are now "already here", so they drop off the list; the other orc is still offered.
  await expect(gm.getByRole('checkbox', { name: /Orc 4/ })).toBeVisible();
  await expect(gm.getByRole('checkbox', { name: /Orc boss/ })).toHaveCount(0);
  await expect(gm.getByRole('checkbox', { name: /Orc 3/ })).toHaveCount(0);

  await gmContext.close();
  await playerContext.close();
});

test('a player edits the name, description and color of the token they control', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('Player edit campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();
  await show(gm, 'People');
  await expect(gm.getByRole('listitem').filter({ hasText: 'Alice' })).toBeVisible();

  // The GM gives Alice a PC token, which is controlled by her by default.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);

  // Alice selects her token, and its edit button opens the editor for her.
  const box = (await player.locator('.canvas canvas').boundingBox())!;
  await player.waitForTimeout(300);
  await player.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(player.getByText('Alice (PC)')).toBeVisible();
  await player.getByRole('button', { name: 'Edit Alice' }).click();

  // She gets name, description, color and image, but none of the GM-only controls.
  await expect(player.locator('app-selected-token-panel').getByLabel('Color')).toBeVisible();
  await expect(player.getByText('Image', { exact: true })).toBeVisible();
  await expect(player.getByLabel('Description')).toBeVisible();
  await expect(player.getByLabel('Controlled by')).toHaveCount(0);

  // Renaming and describing her own token sticks, and the GM sees it.
  await player.getByLabel('Name', { exact: true }).fill('Sir Alice');
  await player.getByLabel('Name', { exact: true }).blur();
  await player.getByLabel('Description').fill('A *sneaky* knight');
  await player.getByLabel('Description').blur();
  await expect
    .poll(async () => (await boardOf(gm)).tokens[0], { timeout: 5000 })
    .toMatchObject({ label: 'Sir Alice', description: 'A *sneaky* knight' });
  await gm.getByRole('button', { name: 'Select Sir Alice' }).hover();
  await expect(gm.getByRole('tooltip').filter({ hasText: 'A sneaky knight' })).toBeVisible();
  await expect(gm.getByRole('tooltip').filter({ hasText: 'Sir Alice[Alice]' })).toBeVisible();
  await gm.mouse.move(0, 0);

  // A revealed object shows up in her Objects list, with its description when she hovers it.
  await show(gm, 'Objects');
  await gm.getByRole('button', { name: 'New object' }).click();
  await gm.locator('app-object-panel').getByLabel('Name', { exact: true }).fill('Chest');
  await gm.locator('app-object-panel').getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'Edit Chest' }).click();
  await gm.locator('app-object-panel').getByLabel('Description').fill('Locked tight');
  await gm.locator('app-object-panel').getByLabel('Description').blur();
  await gm.getByRole('button', { name: 'Reveal Chest' }).click();
  await gm.locator('app-object-panel').getByRole('button', { name: 'Done' }).click();
  await show(player, 'Objects');
  const chestRow = player.getByRole('list', { name: 'Objects' }).getByRole('listitem');
  await expect(chestRow).toHaveText('Chest');
  await player.getByRole('button', { name: 'Select Chest' }).hover();
  await expect(player.getByRole('tooltip')).toHaveText('Locked tight');
  await expect(player.getByRole('button', { name: 'Edit Chest' })).toHaveCount(0);
  await player.mouse.move(0, 0);

  // While players may add tokens, she may also delete her own from the list, after confirming.
  await show(gm, 'Rules');
  await gm.getByLabel('Players can add tokens').check();
  await expect.poll(async () => (await boardOf(player)).settings.playersAddTokens).toBe(true);
  await show(player, 'PCs/NPCs');
  await player.getByRole('button', { name: 'Delete Sir Alice' }).click();
  await expect(player.getByRole('dialog')).toContainText('Sir Alice will be removed');
  await player.getByRole('button', { name: 'Cancel' }).click();
  await expect(player.getByRole('dialog')).toHaveCount(0);
  expect((await boardOf(gm)).tokens).toHaveLength(1);

  await player.getByRole('button', { name: 'Delete Sir Alice' }).click();
  await player.getByRole('dialog').getByRole('button', { name: 'Remove from board' }).click();
  await expect.poll(async () => (await boardOf(gm)).tokens.length).toBe(0);

  // Without that permission the button is gone.
  await show(gm, 'PCs/NPCs');
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  await show(gm, 'Rules');
  await gm.getByLabel('Players can add tokens').uncheck();
  await expect.poll(async () => (await boardOf(player)).settings.playersAddTokens).toBe(false);
  await player.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(player.getByText('Alice (PC)')).toBeVisible();
  await expect(player.getByRole('button', { name: 'Delete Alice' })).toHaveCount(0);

  // The GM deletes from the token list, also after confirming.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'Delete Alice' }).click();
  await expect(gm.getByRole('dialog')).toContainText('Alice will be removed');
  await gm.getByRole('dialog').getByRole('button', { name: 'Remove from board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(0);

  await gmContext.close();
  await playerContext.close();
});

test('the GM drags an object, also under the fog of war', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Campaign name').fill('Object campaign');
  await page.getByLabel('Your name').first().fill('Gwen');
  await page.getByRole('button', { name: /Create game/ }).click();
  await expect(page.getByText('Connected')).toBeVisible();
  await show(page, 'Rules');
  await page.getByLabel('Fog of war', { exact: true }).check();

  await show(page, 'Objects');
  await page.getByRole('button', { name: 'New object' }).click();
  await page
    .getByLabel('Choose object image')
    .setInputFiles({ name: 'table.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
  await page.getByRole('button', { name: 'Add to board' }).click();
  const object = async () => (await snapshotOf(page)).maps[0].objects[0];
  await expect.poll(async () => (await object())?.x).toBeDefined();
  const before = await object();

  // New objects appear at the centre of the view.
  const box = (await page.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 80, { steps: 12 });
  await page.mouse.up();

  await expect.poll(async () => (await object()).x).toBeGreaterThan(before.x);
  expect((await object()).y).toBeGreaterThan(before.y);

  // A second object goes on top, first in the list; the list order is the stacking order.
  await page.getByRole('button', { name: 'New object' }).click();
  await page.getByLabel('Name', { exact: true }).fill('chest');
  await page
    .getByLabel('Choose object image')
    .setInputFiles({ name: 'chest.png', mimeType: 'image/png', buffer: pngOf(32, 32) });
  await page.getByRole('button', { name: 'Add to board' }).click();
  const list = page.getByRole('list', { name: 'Objects' }).getByRole('listitem');
  await expect(list).toHaveText([/chest/, /table/]);
  const stack = async () =>
    (await snapshotOf(page)).maps[0].objects.map((o: { name: string }) => o.name);
  await expect.poll(stack).toEqual(['table', 'chest']);

  await page.getByRole('button', { name: 'Move table up or down' }).press('Alt+ArrowUp');
  await expect(list).toHaveText([/table/, /chest/]);
  await expect.poll(stack).toEqual(['chest', 'table']);

  await page
    .getByRole('button', { name: 'Move chest up or down' })
    .dragTo(list.nth(0), { targetPosition: { x: 20, y: 2 } });
  await expect(list).toHaveText([/chest/, /table/]);
  await expect.poll(stack).toEqual(['table', 'chest']);

  // Holding R makes the whole object a rotate handle: grabbed right of its centre and swept to below it with Alt held
  // (15° steps), it turns a quarter clockwise.
  const chest = async () =>
    (await snapshotOf(page)).maps[0].objects.find((o: { name: string }) => o.name === 'chest');
  await page.mouse.move(cx + 12, cy);
  await page.keyboard.down('r');
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(cx + 40, cy + 40, { steps: 6 });
  await page.mouse.move(cx, cy + 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.keyboard.up('r');
  await expect.poll(async () => (await chest()).rotation).toBe(90);
  expect((await chest()).x).toBe(before.x);

  // Without Alt the turn is free.
  await page.mouse.move(cx, cy + 12);
  await page.keyboard.down('r');
  await page.mouse.down();
  await page.mouse.move(cx - 23, cy + 50, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('r');
  await expect.poll(async () => (await chest()).rotation).not.toBe(90);
  expect((await chest()).rotation % 15).not.toBe(0);

  // E turns the selected object clockwise to the next whole 15°, Q back; from a step they turn a full 15°.
  const free = (await chest()).rotation;
  const next = (Math.floor(free / 15) + 1) * 15;
  await page.keyboard.press('e');
  await expect.poll(async () => (await chest()).rotation).toBe(next % 360);
  await page.keyboard.press('e');
  await expect.poll(async () => (await chest()).rotation).toBe((next + 15) % 360);
  await page.keyboard.press('q');
  await expect.poll(async () => (await chest()).rotation).toBe(next % 360);
});

test('tokens are turned like objects', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Campaign name').fill('Turning campaign');
  await page.getByLabel('Your name').first().fill('Gwen');
  await page.getByRole('button', { name: /Create game/ }).click();
  await expect(page.getByText('Connected')).toBeVisible();

  await page.getByRole('button', { name: 'New NPC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Goblin');
  await page.getByRole('button', { name: 'Add to board' }).click();
  const goblin = async () => (await boardOf(page)).tokens[0];
  await expect.poll(async () => (await goblin())?.x).toBeDefined();
  const before = await goblin();
  expect(before.rotation).toBe(0);

  // New tokens appear at the centre of the view. Holding R makes the whole token a rotate handle: grabbed right of
  // its centre and swept to below it with Alt held (15° steps), it turns a quarter clockwise and stays put.
  const box = (await page.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx + 4, cy);
  await page.keyboard.down('r');
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(cx + 40, cy + 40, { steps: 6 });
  await page.mouse.move(cx, cy + 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.keyboard.up('r');
  await expect.poll(async () => (await goblin()).rotation).toBe(90);
  expect(await goblin()).toMatchObject({ x: before.x, y: before.y });

  // Without Alt the turn is free.
  await page.mouse.move(cx, cy + 4);
  await page.keyboard.down('r');
  await page.mouse.down();
  await page.mouse.move(cx - 23, cy + 50, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('r');
  await expect.poll(async () => (await goblin()).rotation).not.toBe(90);
  expect((await goblin()).rotation % 15).not.toBe(0);

  // E turns the selected token clockwise to the next whole 15°, Q back.
  const free = (await goblin()).rotation;
  const next = (Math.floor(free / 15) + 1) * 15;
  await page.keyboard.press('e');
  await expect.poll(async () => (await goblin()).rotation).toBe(next % 360);
  await page.keyboard.press('q');
  await page.keyboard.press('q');
  await expect.poll(async () => (await goblin()).rotation).toBe((next - 30 + 360) % 360);

  // Dragging it afterwards keeps the way it faces.
  const turned = (await goblin()).rotation;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 100, cy + 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await goblin()).x).toBeGreaterThan(before.x);
  expect((await goblin()).rotation).toBe(turned);
});

test('Shift with the eraser key takes out only the stretch of a wall between crossings', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Campaign name').fill('Wall campaign');
  await page.getByLabel('Your name').first().fill('Gwen');
  await page.getByRole('button', { name: /Create game/ }).click();
  await expect(page.getByText('Connected')).toBeVisible();

  // A plus sign: one wall across the middle of the board, one down through it.
  const box = (await page.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await show(page, 'Walls');
  await page.getByRole('button', { name: 'Wall', exact: true }).click();
  await page.waitForTimeout(500);
  await page.mouse.click(cx - 150, cy);
  await page.mouse.click(cx + 150, cy);
  await page.keyboard.press('Escape');
  await page.mouse.click(cx, cy - 150);
  await page.mouse.click(cx, cy + 150);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(page)).walls.length).toBe(2);
  const [across, down] = (await boardOf(page)).walls;

  // Holding the eraser key (Space) highlights what it would take: with Shift, only the right arm of the cross.
  const arm = (dx: number) =>
    page.screenshot({ clip: { x: cx + dx - 40, y: cy - 12, width: 80, height: 24 } });
  const [right, left] = [await arm(110), await arm(-110)];
  await page.mouse.move(cx + 90, cy + 2);
  await page.keyboard.down('Space');
  await page.keyboard.down('Shift');
  await expect.poll(async () => (await arm(110)).equals(right)).toBe(false);
  expect((await arm(-110)).equals(left)).toBe(true); // Without Shift the whole wall would go.
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await arm(-110)).equals(left)).toBe(false);

  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Space');
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await boardOf(page)).walls.length).toBe(2);
  const afterPiece = (await boardOf(page)).walls;
  expect(afterPiece.map((w: { id: string }) => w.id)).toContain(down.id);
  const leftArm = afterPiece.find((w: { id: string }) => w.id !== down.id);
  expect(leftArm).toMatchObject({ x1: across.x1, y1: across.y1, x2: down.x1, y2: across.y2 });
  // Releasing the keys gives the wall tool back.
  await expect(page.getByRole('button', { name: 'Wall', exact: true })).toHaveClass(/active/);

  // Without Shift the eraser takes the whole wall under it, here the one going down.
  await page.keyboard.down('Space');
  await page.mouse.move(cx + 2, cy + 90);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect
    .poll(async () => (await boardOf(page)).walls.map((w: { id: string }) => w.id))
    .toEqual([leftArm.id]);
});

test('an object needs no image: it is a plain shape', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Campaign name').fill('Object campaign');
  await page.getByLabel('Your name').first().fill('Gwen');
  await page.getByRole('button', { name: /Create game/ }).click();
  await expect(page.getByText('Connected')).toBeVisible();

  await show(page, 'Objects');
  await page.getByRole('button', { name: 'New object' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Pillar');
  await page.getByLabel('Circle', { exact: true }).check();
  await page.getByRole('button', { name: 'Add to board' }).click();

  const object = async () => (await snapshotOf(page)).maps[0].objects[0];
  await expect.poll(async () => (await object())?.name).toBe('Pillar');
  expect(await object()).toMatchObject({ imageId: null, round: true });
});

test('Alt pressed while dragging snaps tokens and objects to the grid; held from the press it pings', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Campaign name').fill('Snap campaign');
  await page.getByLabel('Your name').first().fill('Gwen');
  await page.getByRole('button', { name: /Create game/ }).click();
  await expect(page.getByText('Connected')).toBeVisible();
  const offGrid = (v: number, at: number, step = 70) => (((v - at) % step) + step) % step;

  await page.getByRole('button', { name: 'New NPC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Goblin');
  await page.getByRole('button', { name: 'Add to board' }).click();
  const goblin = async () => (await boardOf(page)).tokens[0];
  await expect.poll(async () => (await goblin())?.x).toBeDefined();

  // New tokens and objects appear at the centre of the view.
  const box = (await page.locator('.canvas canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const start = await goblin();

  // Alt held from the press is an Alt+click: it pings and leaves the token where it is.
  await page.mouse.move(cx, cy);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(cx + 90, cy + 70, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(300);
  expect(await goblin()).toMatchObject({ x: start.x, y: start.y });

  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 100, cy + 60, { steps: 6 });
  await page.keyboard.down('Alt');
  await page.mouse.move(cx + 113, cy + 71, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  // Tokens snap to half squares, like walls and grid lines.
  await expect.poll(async () => offGrid((await goblin()).x, 0, 35)).toBe(0);
  expect(offGrid((await goblin()).y, 0, 35)).toBe(0);
  expect((await goblin()).x).toBeGreaterThan(start.x);

  // A 2 by 1 object snaps with its edges on grid lines or halfway between them, so its centre is on half squares.
  await show(page, 'Objects');
  await page.getByRole('button', { name: 'New object' }).click();
  await page
    .getByLabel('Choose object image')
    .setInputFiles({ name: 'table.png', mimeType: 'image/png', buffer: pngOf(64, 32) });
  await page.getByLabel('Width (squares)').fill('2');
  await page.getByRole('button', { name: 'Add to board' }).click();
  const table = async () => (await snapshotOf(page)).maps[0].objects[0];
  await expect.poll(async () => (await table())?.width).toBe(2);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 90, cy - 50, { steps: 6 });
  await page.keyboard.down('Alt');
  await page.mouse.move(cx - 101, cy - 63, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(async () => offGrid((await table()).x, 0, 35)).toBe(0);
  expect(offGrid((await table()).y, 0, 35)).toBe(0);
});

test('pings on another map make its tab blink, and the GM can pull everybody there', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await gm.getByLabel('Campaign name').fill('Ping campaign');
  await gm.getByLabel('Your name').first().fill('Gwen');
  await gm.getByRole('button', { name: /Create game/ }).click();
  await expect(gm.getByText('Connected')).toBeVisible();
  const joinCode = (await gm.locator('.invite code').innerText()).trim();
  await player.goto(`/#/join/${joinCode}`);
  await player.getByLabel('Your name').last().fill('Alice');
  await player.getByRole('button', { name: /Join as player/ }).click();
  await expect(player.getByText('Connected')).toBeVisible();

  // The GM works on a second map that the players can see; the player stays on the first.
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByLabel('Show Map 2 to players').check();
  await expect(player.getByRole('tab')).toHaveText(['Map 1', 'Map 2']);
  await expect(player.getByRole('tab', { name: 'Map 1' })).toHaveAttribute('aria-selected', 'true');

  // Alt+click pings: the player's tab for that map blinks.
  const gmBox = (await gm.locator('.canvas canvas').boundingBox())!;
  await gm.mouse.move(gmBox.x + gmBox.width / 2, gmBox.y + gmBox.height / 2);
  await gm.keyboard.down('Alt');
  await gm.mouse.down();
  await gm.mouse.up();
  await gm.keyboard.up('Alt');
  await expect(player.locator('.tab.pinged')).toHaveText(/Map 2/);
  await player.getByRole('tab', { name: 'Map 2' }).click();
  await expect(player.locator('.tab.pinged')).toHaveCount(0);
  await player.getByRole('tab', { name: 'Map 1' }).click();

  // Press and hold pings too: the player holds still on Map 1 and the GM's Map 1 tab blinks.
  const playerBox = (await player.locator('.canvas canvas').boundingBox())!;
  await player.mouse.move(playerBox.x + playerBox.width / 2, playerBox.y + playerBox.height / 2);
  await player.mouse.down();
  await player.waitForTimeout(800);
  await player.mouse.up();
  await expect(gm.locator('.tab.pinged')).toHaveText(/Map 1/);

  // Shift+Alt+click pulls the player over to the GM's map.
  await gm.mouse.move(gmBox.x + gmBox.width / 3, gmBox.y + gmBox.height / 3);
  await gm.keyboard.down('Shift');
  await gm.keyboard.down('Alt');
  await gm.mouse.down();
  await gm.mouse.up();
  await gm.keyboard.up('Alt');
  await gm.keyboard.up('Shift');
  await expect(player.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');

  await gmContext.close();
  await playerContext.close();
});
