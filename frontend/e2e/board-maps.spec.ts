import { expect, Page, test } from '@playwright/test';
import {
  pngOf,
  snapshotOf,
  addBlankMap,
  closePlayerRules,
  pcMoves,
  personListed,
  show,
  boardOf,
  visibleBoard,
  viewAround,
  expectConnected,
  drag,
  dismissGettingStarted,
  createGame,
  joinAs,
  joinCodeOf,
} from './board-helpers';

test('players cannot uncover the map by walking around; the GM decides when fog is recalculated', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await createGame(gm, 'Fog campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await show(gm, 'People');
  await expect(personListed(gm, 'Alice')).toBeVisible();

  // Alice's PC starts in the PC area at the top left of the board, the goblin in the NPC area below it.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'New NPC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Goblin');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'Reveal Goblin' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(2);
  await dismissGettingStarted(gm);
  const tokenOf = async (label: string) =>
    (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === label);
  const alice = await tokenOf('Alice');
  const goblinStart = await tokenOf('Goblin');

  // The GM drags the goblin along the bottom of the board, well out of Alice's sight.
  const nearGoblin = await viewAround(gm, 'Goblin');
  await drag(
    gm,
    nearGoblin(goblinStart.x, goblinStart.y),
    nearGoblin(goblinStart.x + 420, goblinStart.y),
  );
  await expect.poll(async () => (await tokenOf('Goblin')).x).toBeGreaterThan(goblinStart.x + 300);
  const goblin = await tokenOf('Goblin');

  // Vision only matters under fog, so it is offered only once fog is on. Nothing is three squares from Alice.
  const nearAlice = await viewAround(gm, 'Alice');
  const click = async (at: { x: number; y: number }) => gm.mouse.click(at.x, at.y);
  await click(nearAlice(alice.x, alice.y));
  await expect(gm.getByTitle('Alice (PC): double-click to edit', { exact: true })).toBeVisible();
  await expect(gm.getByLabel('Vision (squares)')).toHaveCount(0);
  await click(nearAlice(alice.x + 210, alice.y + 210));

  // Fog on (each map has its own, in the Map section): the goblin disappears for the player, but not for the GM.
  await expect(gm.getByRole('button', { name: 'Update FoW' })).toHaveCount(0);
  await show(gm, 'Map');
  await gm.getByRole('checkbox', { name: 'Fog of war', exact: true }).check();
  await expect(gm.getByRole('button', { name: 'Update FoW' })).toBeVisible();
  await expect.poll(async () => (await boardOf(player)).fog).not.toBeNull();
  const blindFog = (await boardOf(player)).fog;

  // New PCs see nothing until the GM turns their vision on.
  await click(nearAlice(alice.x, alice.y));
  await expect(gm.getByTitle('Alice (PC): double-click to edit', { exact: true })).toBeVisible();
  await gm.locator('app-selected-token-panel').getByRole('button', { name: 'Edit Alice' }).click();
  await gm.getByRole('button', { name: 'Activate vision (6 squares)' }).click();
  await expect.poll(async () => (await tokenOf('Alice')).visionRadius).toBe(6);
  await click(nearAlice(alice.x + 210, alice.y + 210));
  await gm.getByRole('button', { name: 'Update FoW' }).click();
  await expect.poll(async () => (await boardOf(player)).fog.visible).not.toEqual(blindFog.visible);
  await expect
    .poll(async () => (await boardOf(player)).tokens.map((t: { label: string }) => t.label))
    .toEqual(['Alice']);
  expect((await boardOf(gm)).tokens).toHaveLength(2);
  const hiddenFog = (await boardOf(player)).fog;
  expect(hiddenFog).not.toBeNull();
  expect((await boardOf(player)).walls).toEqual([]);

  // Alice walks right up to the goblin (a square above it). Auto recalculation is off, so she learns nothing.
  // She goes in steps, each from the middle of her view, as the panels cover the rest.
  for (let step = 1; step <= 4; step++) {
    const from = await tokenOf('Alice');
    const to = {
      x: alice.x + ((goblin.x - alice.x) * step) / 4,
      y: alice.y + ((goblin.y - 70 - alice.y) * step) / 4,
    };
    const nearHer = await viewAround(player, 'Alice');
    await drag(player, nearHer(from.x, from.y), nearHer(to.x, to.y));
    await expect.poll(async () => (await tokenOf('Alice')).y).toBeGreaterThan(from.y + 100);
  }
  await expect.poll(async () => (await tokenOf('Alice')).y).toBeGreaterThan(goblin.y - 200);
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

test('the GM reveals maps to the players one by one with the eye on the tabs', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await createGame(gm, 'Map campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);

  // A new campaign has one map, which the player sees without any tabs to choose from.
  await expect(gm.getByRole('tab')).toHaveText(['Map 1']);
  await expect(player.getByRole('tab')).toHaveCount(0);

  // The GM adds a second map, which starts hidden, and puts a dragon on it.
  await addBlankMap(gm);
  await expect(gm.getByRole('tab')).toHaveText(['Map 1', 'Map 2']);
  await expect(gm.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(gm.getByLabel('Show Map 2 to players')).toHaveAttribute('aria-pressed', 'false');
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
  await gm.getByLabel('Show Map 2 to players').click();
  await expect(gm.getByLabel('Show Map 2 to players')).toHaveAttribute('aria-pressed', 'true');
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
  await gm.getByLabel('Show Dragon lair to players').click();
  await expect(player.getByRole('tab')).toHaveCount(0);
  expect((await snapshotOf(player)).maps).toHaveLength(1);
  expect((await snapshotOf(gm)).maps[1].tokens).toHaveLength(1); // nothing was deleted

  // Deleting a map asks first.
  await gm.getByRole('button', { name: 'Delete map Dragon lair' }).click();
  await gm.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(gm.getByRole('tab')).toHaveCount(2);
  await gm.getByRole('button', { name: 'Delete map Dragon lair' }).click();
  await gm.getByRole('dialog').getByRole('button', { name: 'Delete map', exact: true }).click();
  await expect(gm.getByRole('tab')).toHaveText(['Map 1']);
  await expect(gm.getByRole('button', { name: /^Delete / })).toHaveCount(0); // the last map stays

  await gm.screenshot({ path: 'test-results/maps-gm.png' });
  await gmContext.close();
  await playerContext.close();
});

test('the GM chooses the size of the board of each map', async ({ browser }) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await createGame(gm, 'Size campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);

  await show(gm, 'Map');
  // The size and the grid are folded until opened, as they are set once a map; they stay open in this browser.
  await gm.getByRole('button', { name: 'Unfold Size' }).click();
  await gm.getByRole('button', { name: 'Unfold Grid' }).click();
  const width = gm.getByLabel('Board width in squares');
  const height = gm.getByLabel('Board height in squares');
  const apply = gm.getByRole('button', { name: 'Set size' });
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
    gm.getByText('Set size can only grow the board; Fit to content also shrinks it.'),
  ).toBeVisible();

  // By default the center stays in place and the board grows on all sides; an odd number of new squares puts the
  // extra one at the bottom. The corner moves, not the content.
  await width.fill('40');
  await height.fill('25');
  await apply.click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].worldWidth, { timeout: 10_000 })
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
    .poll(async () => (await snapshotOf(player)).maps[0].worldWidth, { timeout: 10_000 })
    .toBe(3010);
  expect((await snapshotOf(player)).maps[0]).toMatchObject({ originX: -350, originY: -140 });
  await expect(width).toHaveValue('43');

  // The size belongs to the map: a new map starts at the default size, and the old one keeps its own.
  await addBlankMap(gm);
  await expect(gm.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(width).toHaveValue('30');
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await expect(width).toHaveValue('43');
  await expect(height).toHaveValue('25');

  // Players cannot change it.
  await expect(player.getByRole('button', { name: 'Set size' })).toHaveCount(0);

  // The picture can be scaled against the grid. Without a picture there is nothing to scale, nor a slider; an
  // uploaded one opens Fit to the grid, to line it up.
  const scale = gm.getByRole('slider', { name: /^Image scale/ });
  await expect(scale).toHaveCount(0);
  await gm.getByLabel('Choose background image').setInputFiles({
    name: 'map.png',
    mimeType: 'image/png',
    buffer: pngOf(400, 300),
  });
  await expect(scale).toBeVisible();
  await expect(scale).toHaveValue('100');
  expect((await snapshotOf(player)).maps[0]).toMatchObject({ imageScale: 1, worldWidth: 400 });
  await scale.fill('150');
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageScale, { timeout: 10_000 })
    .toBe(1.5);
  await expect(gm.locator('details.fit summary')).toContainText('· 150%');
  await gm.getByRole('button', { name: 'Reset image scale' }).click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageScale, { timeout: 10_000 })
    .toBe(1);
  await scale.fill('50');
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageScale, { timeout: 10_000 })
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
    .poll(async () => (await snapshotOf(player)).maps[0].imageOffsetY, { timeout: 10_000 })
    .toBe(-70);
  expect((await snapshotOf(player)).maps[0]).toMatchObject({
    imageOffsetX: 140,
    imageOffsetY: -70,
  });
  await gm.getByRole('button', { name: 'Reset image position' }).click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].imageOffsetX, { timeout: 10_000 })
    .toBe(0);
  expect((await snapshotOf(player)).maps[0].imageOffsetY).toBe(0);
  await expect(player.getByLabel('Image X offset')).toHaveCount(0);

  // At half its size the 400 by 300 picture leaves board color showing; Fit the board makes the board
  // the whole squares around it, at once as nothing is left off the board.
  await expect(gm.locator('.board-fit p')).toHaveText(
    'Board color shows past the picture on the right and bottom. The board becomes 3 by 3 squares.',
  );
  await gm.getByRole('button', { name: 'Fit the board', exact: true }).click();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].worldWidth, { timeout: 10_000 })
    .toBe(210);
  expect((await snapshotOf(player)).maps[0]).toMatchObject({
    worldHeight: 210,
    originX: 0,
    originY: 0,
    imageScale: 0.5,
  });
  await expect(gm.locator('.board-fit p')).toHaveText('The board fits the picture.');
  await expect(gm.getByRole('button', { name: 'Fit the board', exact: true })).toBeDisabled();
  await expect(player.getByRole('button', { name: 'Fit the board', exact: true })).toHaveCount(0);

  // Fit to content fits the board to what is placed on it, not to its picture (the background, which the new edges cut
  // off): with only a picture on the board, there is nothing to fit it to, and no dialog asks.
  const fit = gm.getByRole('button', { name: 'Fit to content...' });
  await fit.click();
  await expect(
    gm.getByText('There is nothing on the board to fit it to (its picture does not count).'),
  ).toBeVisible();
  await expect(gm.getByRole('dialog')).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Fit to content...' })).toHaveCount(0);

  // The grid lines over the map show, and the GM can switch them off per map for everybody.
  const grid = gm.getByLabel('Show grid lines');
  await expect(grid).toBeChecked();
  expect((await snapshotOf(player)).maps[0].showGrid).toBe(true);
  await grid.uncheck();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].showGrid, { timeout: 10_000 })
    .toBe(false);
  await gm.getByRole('tab', { name: 'Map 2' }).click();
  await expect(grid).toBeChecked();
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await expect(grid).not.toBeChecked();
  await expect(player.getByLabel('Show grid lines')).toHaveCount(0);
  await grid.check();
  await expect
    .poll(async () => (await snapshotOf(player)).maps[0].showGrid, { timeout: 10_000 })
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
    .poll(async () => (await snapshotOf(player)).maps[0].gridColor, { timeout: 10_000 })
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
    .poll(async () => (await snapshotOf(player)).maps[0].gridOpacity, { timeout: 10_000 })
    .toBe(0.2);
  await gm.getByRole('tab', { name: 'Map 2' }).click();
  await expect(gridOpacity).toHaveValue('50');
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await expect(gridOpacity).toHaveValue('20');

  await gmContext.close();
  await playerContext.close();
});

test('Shift with the eraser key takes out only the stretch of a wall between crossings', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'Wall campaign');
  await expectConnected(page);

  // A plus sign: one wall across the middle of the board, one down through it.
  await dismissGettingStarted(page);
  const box = await visibleBoard(page);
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

test('the GM lays floors, by rectangle and corner by corner, and the players get them', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  const player = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'Floor campaign');
  await expectConnected(gm);
  await player.goto(`/#/join/${await joinCodeOf(gm)}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  const floors = async (page: Page) => (await snapshotOf(page)).maps[0].floors;
  // The floors are laid where the card lies, in the top right corner of the board.
  await dismissGettingStarted(gm);

  await show(gm, 'Floors');
  const canvas = await visibleBoard(gm);
  const at = (fx: number, fy: number) =>
    [canvas.x + canvas.width * fx, canvas.y + canvas.height * fy] as const;

  // A rectangle of planks, whose texture is made the first time: a click on one corner, then one on the opposite.
  await gm.getByRole('button', { name: 'Rectangular floor' }).click();
  await gm.mouse.click(...at(0.55, 0.3), { delay: 60 });
  await gm.waitForTimeout(450); // not a double click
  await gm.mouse.move(...at(0.6, 0.4));
  await gm.mouse.click(...at(0.7, 0.5), { delay: 60 });
  await expect.poll(async () => (await floors(gm)).length, { timeout: 20_000 }).toBe(1);
  expect((await floors(gm))[0]).toMatchObject({ name: 'Wooden planks', tileSquares: 16 });

  // Corner by corner: it closes where it meets itself, without the line it began with.
  await gm.getByRole('button', { name: 'Floor', exact: true }).click();
  for (const [fx, fy] of [
    [0.75, 0.2],
    [0.75, 0.6],
    [0.9, 0.6],
    [0.9, 0.4],
    [0.72, 0.4],
  ] as const) {
    await gm.mouse.click(...at(fx, fy), { delay: 60 });
    await gm.waitForTimeout(450); // not a double click
  }
  await expect.poll(async () => (await floors(gm)).length, { timeout: 20_000 }).toBe(2);
  expect((await floors(gm))[1].points).toHaveLength(8);
  await expect.poll(async () => (await floors(player)).length).toBe(2);

  // Deleted from the list, and back.
  await gm.getByRole('button', { name: 'Delete Wooden planks' }).first().click();
  await expect.poll(async () => (await floors(player)).length).toBe(1);
  await gm.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await floors(player)).length).toBe(2);
});

test('the GM imports a DD2VTT file with the + after the map tabs, as a new hidden map named after it', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'Import');
  await expectConnected(page);

  const room = {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 4, y: 3 }, pixels_per_grid: 50 },
    line_of_sight: [
      [
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 3, y: 2 },
      ],
    ],
    portals: [],
    lights: [],
    environment: { baked_lighting: true },
    image: pngOf(200, 150).toString('base64'),
  };
  await page.getByRole('button', { name: 'Add map' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Import DD2VTT map...' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'Cellar.dd2vtt',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(room)),
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();

  // The new map opens beside the first, hidden from the players, with the file's walls; the first stays as it was.
  await expect(page.getByRole('tab', { name: 'Cellar' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Show Cellar to players')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('app-notice-card').getByText(/Imported 2 walls/)).toBeVisible();
  const maps = (await snapshotOf(page)).maps as { name: string; walls: unknown[] }[];
  expect(maps.map((m) => [m.name, m.walls.length])).toEqual([
    ['Map 1', 0],
    ['Cellar', 2],
  ]);
});

test("walls stop the tokens players drag across them, not the GM's; Escape puts a dragged token back; waypoints go round", async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();
  await gm.goto('/');
  await createGame(gm, 'Walls campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);

  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  await dismissGettingStarted(gm);
  const alice = async () => (await boardOf(gm)).tokens[0];
  const start = await alice();

  // A new map has walls stop the players' tokens. The GM draws a wall three squares right of Alice.
  expect((await snapshotOf(gm)).maps[0].wallsStopTokens).toBe(true);
  // They also go round the walls their players know of, which the end shows; until then the GM turns that off, so
  // that a wall stops them.
  await show(gm, 'Map');
  await gm.getByRole('button', { name: 'Unfold Grid' }).click();
  const goRound = gm.getByRole('checkbox', { name: "Players' tokens go round walls" });
  await expect(goRound).toBeChecked();
  await goRound.uncheck();
  await expect.poll(async () => (await snapshotOf(gm)).maps[0].wallsRouteTokens).toBe(false);
  const nearGm = await viewAround(gm, 'Alice');
  await show(gm, 'Walls');
  await gm.getByRole('button', { name: 'Wall', exact: true }).click();
  await gm.waitForTimeout(500);
  const wallFrom = nearGm(start.x + 210, start.y - 140);
  const wallTo = nearGm(start.x + 210, start.y + 280);
  await gm.mouse.click(wallFrom.x, wallFrom.y);
  await gm.mouse.click(wallTo.x, wallTo.y);
  await gm.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(player)).walls.length).toBe(1);
  const [wall] = (await boardOf(gm)).walls;
  expect(wall.x1).toBeGreaterThan(start.x);

  // Alice's player drags her well past it: she stops her radius short of the wall, never beyond it.
  const nearHer = await viewAround(player, 'Alice');
  await drag(player, nearHer(start.x, start.y), nearHer(wall.x1 + 210, start.y));
  await expect.poll(async () => (await alice()).x).toBeGreaterThan(start.x + 70);
  await player.waitForTimeout(300);
  const stopped = await alice();
  expect(stopped.x).toBeLessThan(wall.x1);
  expect(stopped.x).toBeGreaterThan(wall.x1 - 40);

  // Escape during a drag puts her back where the drag started, for everybody.
  const from = nearHer(stopped.x, stopped.y);
  await player.mouse.move(from.x, from.y);
  await player.mouse.down();
  await player.mouse.move(from.x, from.y + 120, { steps: 8 });
  await player.keyboard.press('Escape');
  await player.mouse.up();
  await player.waitForTimeout(300);
  expect(await alice()).toMatchObject({ x: stopped.x, y: stopped.y });

  // Space sets waypoints while dragging: below the wall's end, then past the wall, then up to her row again. The
  // server checks each leg, and none meets the wall. Backspace takes back one set by mistake.
  const below = Math.max(wall.y1, wall.y2) + 70;
  const beyond = wall.x1 + 105;
  const way = [
    nearHer(stopped.x, below),
    nearHer(stopped.x + 35, below + 70),
    nearHer(beyond, below),
    nearHer(beyond, stopped.y),
  ];
  await player.mouse.move(from.x, from.y);
  await player.mouse.down();
  await player.mouse.move(way[0].x, way[0].y, { steps: 8 });
  await player.keyboard.press('Space');
  await player.mouse.move(way[1].x, way[1].y, { steps: 4 });
  await player.keyboard.press('Space');
  await player.keyboard.press('Backspace');
  await player.mouse.move(way[2].x, way[2].y, { steps: 8 });
  await player.keyboard.press('Space');
  await player.mouse.move(way[3].x, way[3].y, { steps: 8 });
  await player.mouse.up();
  await expect.poll(async () => (await alice()).x).toBeGreaterThan(wall.x1);
  const round = await alice();
  expect(Math.abs(round.y - stopped.y)).toBeLessThan(10);

  // The GM, the Move tool back in hand, drags her back through it.
  const nearGmAgain = await viewAround(gm, 'Alice');
  await gm.getByRole('button', { name: 'Move', exact: true }).click();
  await drag(gm, nearGmAgain(round.x, round.y), nearGmAgain(wall.x1 - 105, round.y));
  await expect.poll(async () => (await alice()).x).toBeLessThan(wall.x1);

  // With going round on again, her player drags her straight past the wall, and she takes the way round it.
  await show(gm, 'Map');
  await goRound.check();
  await expect.poll(async () => (await snapshotOf(gm)).maps[0].wallsRouteTokens).toBe(true);
  const back = await alice();
  const nearHerAgain = await viewAround(player, 'Alice');
  await drag(player, nearHerAgain(back.x, back.y), nearHerAgain(wall.x1 + 105, back.y));
  await expect.poll(async () => (await alice()).x).toBeGreaterThan(wall.x1);

  await gmContext.close();
  await playerContext.close();
});

test('new PCs join the party without the corner being explored, and the GM away pauses the players', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  const player = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'Party campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await dismissGettingStarted(gm);

  const tokenOf = async (label: string) =>
    (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === label);
  /** Whether the players have ever seen the square at the board's top left, where PCs wait for the party. */
  const cornerExplored = async () => {
    const { fog } = await boardOf(player);
    const cell = Math.floor(35 / fog.cellSize) * (fog.cols + 1);
    return ((Buffer.from(fog.explored, 'base64')[cell >> 3] ?? 0) & (1 << (cell & 7))) !== 0;
  };
  const addPc = async (name: string) => {
    await gm.getByLabel('Name', { exact: true }).fill(name);
    await gm.getByRole('button', { name: 'Add to board' }).click();
    await expect.poll(async () => await tokenOf(name)).toBeTruthy();
  };

  // Two PCs wait in the corner; the fog follows by itself.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await addPc('Ari');
  await addPc('Bo');
  await show(gm, 'Map');
  await gm.getByRole('checkbox', { name: 'Fog of war', exact: true }).check();
  await gm.getByRole('button', { name: 'Unfold Fog of war' }).click();
  await gm.getByRole('checkbox', { name: 'Auto Update FoW' }).check();
  // PCs explore what they pass too, but being brought to the party is no walk.
  await expect(gm.getByRole('checkbox', { name: 'Explore along the way' })).toBeChecked();
  const fogBox = gm.getByRole('group', { name: 'Fog of war' });
  await expect(fogBox.getByRole('status')).toContainText('Drag them to where they start first');
  await expect(fogBox.getByRole('button', { name: 'Activate here (6 squares)' })).toBeVisible();

  // The GM drags Ari to the start, far from the corner, and turns the vision on.
  const ari = await tokenOf('Ari');
  const near = await viewAround(gm, 'Ari');
  await drag(gm, near(ari.x, ari.y), near(ari.x + 1050, ari.y + 700));
  await expect.poll(async () => (await tokenOf('Ari')).x).toBeGreaterThan(ari.x + 900);
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'Activate vision for Ari' }).click();
  await expect.poll(async () => (await tokenOf('Ari')).visionRadius).toBe(6);
  await expect.poll(async () => (await boardOf(gm)).fog.visible).toMatch(/[^A=]/);

  // Bo, still in the corner, is brought along before seeing anything; Undo puts Bo back, blind.
  const farFrom = async (name: string) => {
    const [a, b] = [await tokenOf('Ari'), await tokenOf(name)];
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / 70;
  };
  const card = (text: string) => gm.locator('app-notice-card').filter({ hasText: text });
  await gm.getByRole('button', { name: 'Activate vision for Bo' }).click();
  await expect.poll(async () => (await tokenOf('Bo')).visionRadius).toBe(6);
  expect(await farFrom('Bo')).toBeLessThanOrEqual(3);
  await card('Bo joined the party.').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => await farFrom('Bo')).toBeGreaterThan(3);
  expect((await tokenOf('Bo')).visionRadius).toBe(0);

  // A new PC arrives beside Ari at once.
  await gm.getByRole('button', { name: 'New PC' }).click();
  await addPc('Cy');
  expect(await farFrom('Cy')).toBeLessThanOrEqual(3);
  await gm.waitForTimeout(500); // the fog follows a moment after a change
  expect(await cornerExplored()).toBe(false);

  // The GM goes away for a moment, with the players paused, and comes back letting them move.
  await gm.getByRole('button', { name: /^Gwen/ }).click();
  await gm.getByRole('menuitem', { name: 'Away, and pause the players' }).click();
  await expect(
    player
      .locator('app-notice-card')
      .filter({ hasText: "The GM is away for a moment and paused the players' moves." }),
  ).toBeVisible();
  expect((await boardOf(player)).settings.playersFrozen).toBe(true);
  await gm.getByRole('button', { name: /^Gwen/ }).click();
  await gm.getByRole('menuitem', { name: "I'm back, let the players move" }).click();
  await expect.poll(async () => (await boardOf(player)).settings.playersFrozen).toBe(false);
  await expect(card('still paused')).toHaveCount(0);
});

test('a player goes up the stairs the GM joined on the map, and takes it back with Undo', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'Tower');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  const code = await joinCodeOf(gm);
  await gm.keyboard.press('Escape');
  await pcMoves(gm, 'All PCs');
  await closePlayerRules(gm);
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(gm)).tokens.length).toBe(1);
  const pc = (await boardOf(gm)).tokens[0];
  // The middles of two squares, three and nine to the right of the PC's.
  const square = (v: number) => Math.floor(v / 70) * 70 + 35;
  const foot = { x: square(pc.x) + 210, y: square(pc.y) };
  const top = { x: square(pc.x) + 630, y: square(pc.y) };

  // The GM clicks the foot and the top on the bare map, and shows both to the players.
  const onGm = await viewAround(gm, 'Alice');
  await show(gm, 'Objects');
  await gm.getByRole('button', { name: '+ Stairs' }).click();
  await expect(gm.getByText('Click the foot of the stairs, then the top.')).toBeVisible();
  await gm.waitForTimeout(300); // the board takes the tool a frame after the panel says so
  const footOnGm = onGm(foot.x, foot.y);
  await gm.mouse.click(footOnGm.x, footOnGm.y);
  await expect(gm.getByText('Now click the top.')).toBeVisible();
  const topOnGm = onGm(top.x, top.y);
  await gm.mouse.click(topOnGm.x, topOnGm.y);
  await gm.locator('app-notice-card').getByRole('button', { name: 'Show both' }).click();
  await expect
    .poll(
      async () =>
        (await snapshotOf(gm)).maps[0].objects.filter((o: { revealed: boolean }) => o.revealed)
          .length,
    )
    .toBe(2);
  await gm.keyboard.press('Escape');

  // The player drops the PC on the foot: Go up shows beside it, and takes it to the top.
  const player = await (await browser.newContext()).newPage();
  await player.goto(`/#/join/${code}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  const onPlayer = await viewAround(player, 'Alice');
  await drag(player, onPlayer(pc.x, pc.y), onPlayer(foot.x, foot.y));
  const goUp = player.locator('app-stairs-popover').getByRole('button', { name: 'Go up' });
  await expect(goUp).toBeVisible();
  // The player is told which way the stairs go, never their tag.
  const told = (await snapshotOf(player)).maps[0].objects.map((o: { stairs: unknown }) => o.stairs);
  expect(JSON.stringify(told)).not.toContain('tag":"');
  await goUp.click();
  const at = async () => {
    const { x, y } = (await boardOf(gm)).tokens[0];
    return { x, y };
  };
  await expect.poll(at).toEqual(top);
  await expect(goUp).toHaveCount(0);
  await expect(gm.locator('app-notice-card').getByText('Alice went up the stairs')).toBeVisible();

  await player.locator('app-notice-card').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(at).toEqual(foot);
});

/**
 * Fits the travel map shown in the page's view, with Travel in hand, and gives where the middle of a hex (flat side up)
 * is on the screen.
 */
async function onLand(page: Page) {
  await show(page, 'Travel');
  await page.getByRole('button', { name: 'Fit view' }).click();
  await page.waitForTimeout(500);
  const box = await visibleBoard(page);
  const map = (await snapshotOf(page)).maps.find((m: { travel?: unknown }) => m.travel);
  const scale = Math.min(box.width / map.worldWidth, box.height / map.worldHeight) * 0.95;
  const radius = 70 / Math.sqrt(3);
  return (column: number, row: number) => ({
    x: box.x + box.width / 2 + (radius + 1.5 * radius * column - map.worldWidth / 2) * scale,
    y: box.y + box.height / 2 + (35 + 70 * (row + (column % 2) / 2) - map.worldHeight / 2) * scale,
  });
}

test('the party travels over a land: the GM is asked about what it meets, and the players get the explored hexes alone', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'The Vale');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  const code = await joinCodeOf(gm);
  await gm.keyboard.press('Escape');

  // A land of 10 by 8 hexes, a forest in the middle of it.
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByRole('menuitem', { name: 'Travel map...' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('The land');
  await gm.getByLabel('Hexes across').fill('10');
  await gm.getByLabel('Hexes down').fill('8');
  await gm.getByRole('button', { name: 'Make map' }).click();
  await expect(gm.getByRole('tab', { name: 'The land' })).toHaveAttribute('aria-selected', 'true');
  await expect(gm.getByRole('radiogroup', { name: 'How to paint' })).toBeVisible();
  const at = await onLand(gm);
  const landOf = async (page: Page) =>
    (await snapshotOf(page)).maps.find((m: { travel?: unknown }) => m.travel).travel;
  const click = async (column: number, row: number) => {
    const hex = at(column, row);
    await gm.mouse.click(hex.x, hex.y);
  };
  const terrainOf = async (page: Page, column: number, row: number) =>
    Buffer.from((await landOf(page)).terrain, 'base64')[row * 10 + column];
  await show(gm, 'Paint');
  await gm.getByRole('button', { name: 'Hills', exact: true }).click();
  await gm.waitForTimeout(300); // the board takes the tool a frame after the panel says so
  await click(5, 4);
  await expect.poll(() => terrainOf(gm, 5, 4)).toBe(4);

  // The party starts in the west; the players see it once the map is shown to them.
  await show(gm, 'Travel');
  await gm.waitForTimeout(300);
  await click(2, 4);
  await gm.getByRole('button', { name: 'Start here' }).first().click();
  await expect.poll(async () => (await landOf(gm)).parties[0].hex).toBe(42);
  await gm.getByRole('button', { name: 'Show The land to players' }).click();
  const player = await (await browser.newContext()).newPage();
  await player.goto(`/#/join/${code}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await player.getByRole('tab', { name: 'The land' }).click();
  expect(await terrainOf(player, 3, 4)).toBe(3);
  expect(await terrainOf(player, 5, 4)).toBe(0);

  // Something waits in every hex: only the GM is asked, and nobody has moved.
  await show(gm, 'Map');
  const encounters = gm.getByRole('group', { name: 'Encounters', exact: true });
  await encounters.getByRole('button', { name: 'Encounters' }).click();
  await encounters.getByRole('button', { name: 'Add an encounter' }).click();
  const chance = encounters.getByLabel('Chance in each hex, in percent');
  await chance.fill('100');
  await chance.press('Tab');
  await expect.poll(async () => (await landOf(gm)).rules.encounters[0]?.percent).toBe(100);
  await show(gm, 'Travel');
  await gm.waitForTimeout(300);
  await click(6, 4);
  const card = gm.locator('app-hex-card');
  await card.getByRole('button', { name: 'Travel', exact: true }).click();
  const met = gm.getByRole('region', { name: 'Something on the way' });
  await expect(met.getByText('Something on the way. Only you see this.')).toBeVisible();
  await expect(player.getByText('Something on the way')).toHaveCount(0);
  expect((await landOf(gm)).parties[0].hex).toBe(42);

  // Ignored in each of the four hexes, the party goes all the way, and the players see the hills they came through.
  for (let hex = 0; hex < 4; hex++) {
    await met.getByRole('button', { name: 'Ignore it' }).click();
  }
  await expect(met).toHaveCount(0);
  await expect
    .poll(async () => (await landOf(player)).parties[0].hex, { timeout: 15_000 })
    .toBe(46);
  await expect.poll(() => terrainOf(player, 5, 4)).toBe(4);
  expect(await terrainOf(player, 9, 1)).toBe(0);
  expect((await landOf(player)).rules).toBeUndefined();

  // Undo takes the whole journey back, and what it explored.
  const traveled = gm.locator('app-notice-card').filter({ hasText: 'The party traveled 4 hexes' });
  await traveled.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await landOf(player)).parties[0].hex).toBe(42);
  expect(await terrainOf(player, 5, 4)).toBe(0);
});

test('the party splits up, each part with its own time, and NPCs are shown only when the GM says so', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'The Split');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  const code = await joinCodeOf(gm);
  await gm.keyboard.press('Escape');
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByRole('menuitem', { name: 'Travel map...' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('The land');
  await gm.getByLabel('Hexes across').fill('10');
  await gm.getByLabel('Hexes down').fill('8');
  await gm.getByRole('button', { name: 'Make map' }).click();
  await expect(gm.getByRole('radiogroup', { name: 'How to paint' })).toBeVisible();
  const at = await onLand(gm);
  const partiesOf = async (page: Page) =>
    (await snapshotOf(page)).maps.find((m: { travel?: unknown }) => m.travel)?.travel.parties ?? [];
  const click = async (column: number, row: number) => {
    const hex = at(column, row);
    await gm.mouse.click(hex.x, hex.y);
  };
  const card = gm.locator('app-hex-card');
  await gm.waitForTimeout(300);
  await click(2, 4);
  await card.getByRole('button', { name: 'Start here' }).click();
  await gm.getByRole('button', { name: 'Show The land to players' }).click();
  const player = await (await browser.newContext()).newPage();
  await player.goto(`/#/join/${code}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await expect.poll(async () => (await partiesOf(player)).length).toBe(1);

  // The scouts leave from where the party is, and are the ones that travel.
  await show(gm, 'Parties');
  await gm.getByRole('button', { name: '+ Party', exact: true }).click();
  await gm.getByRole('form', { name: 'New party' }).getByLabel('Name').fill('Scouts');
  await gm.getByRole('button', { name: 'Add', exact: true }).click();
  await expect
    .poll(async () => (await partiesOf(player))[1])
    .toMatchObject({ name: 'Scouts', hex: 42 });
  await click(4, 4);
  await card.getByRole('button', { name: 'Travel', exact: true }).click();
  await expect
    .poll(async () => (await partiesOf(player)).map((p: { hex: number }) => p.hex), {
      timeout: 15_000,
    })
    .toEqual([42, 44]);
  await expect(gm.locator('app-notice-card').getByText('Scouts traveled 2 hexes')).toBeVisible();

  // A patrol is hidden from the players until the GM opens its eye.
  await gm.getByRole('button', { name: '+ NPC party' }).click();
  await gm.getByRole('form', { name: 'New party' }).getByLabel('Name').fill('Patrol');
  await gm.getByRole('button', { name: 'Add', exact: true }).click();
  await click(3, 4);
  await card.getByRole('button', { name: 'Start Patrol here' }).click();
  await expect.poll(async () => (await partiesOf(gm))[2]?.hex).toBe(43);
  expect(JSON.stringify(await snapshotOf(player))).not.toContain('Patrol');
  await gm.getByRole('button', { name: 'Stop hiding Patrol' }).click();
  await expect.poll(async () => (await partiesOf(player)).length).toBe(3);

  // Deleted, the scouts are gone from everybody's map, until that is undone.
  await gm.getByRole('button', { name: 'Delete Scouts' }).click();
  await expect.poll(async () => (await partiesOf(player)).length).toBe(2);
  await gm
    .locator('app-notice-card')
    .filter({ hasText: 'Scouts deleted' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect.poll(async () => (await partiesOf(player)).length).toBe(3);
});

test('NPCs of another map join the parties, and the players are told of one only when its eye is opened', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'The Company');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  const code = await joinCodeOf(gm);
  await gm.keyboard.press('Escape');
  await gm.getByRole('button', { name: 'New NPC' }).click();
  for (const name of ['Guide', 'Orc']) {
    await gm.getByLabel('Name', { exact: true }).fill(name);
    await gm.getByRole('button', { name: 'Add to board' }).click();
    await expect.poll(async () => JSON.stringify((await snapshotOf(gm)).maps[0])).toContain(name);
  }
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByRole('menuitem', { name: 'Travel map...' }).click();
  await gm
    .locator('app-new-travel-map-dialog')
    .getByLabel('Name', { exact: true })
    .fill('The land');
  await gm.getByRole('button', { name: 'Make map' }).click();
  await expect(gm.getByRole('radiogroup', { name: 'How to paint' })).toBeVisible();
  await gm.getByRole('button', { name: 'Show The land to players' }).click();
  const player = await (await browser.newContext()).newPage();
  await player.goto(`/#/join/${code}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  const parties = gm.locator('app-parties-panel');
  const keptBy = async (page: Page) =>
    (await snapshotOf(page)).maps
      .filter((m: { travel?: unknown }) => m.travel)
      .flatMap((m: { tokens: { label: string }[] }) => m.tokens.map(({ label }) => label));

  // The guide of the first map comes along, hidden from the players as it is there.
  await show(gm, 'Parties');
  await parties.getByRole('button', { name: 'Add to The party' }).click();
  await parties.getByRole('checkbox', { name: 'Guide (NPC)' }).check();
  await parties.getByRole('button', { name: 'Add 1' }).click();
  await expect.poll(() => keptBy(gm)).toEqual(['Guide']);
  await expect(parties.getByRole('checkbox', { name: 'Guide (NPC)' })).toBeDisabled();
  expect(await keptBy(player)).toEqual([]);
  await parties.getByRole('button', { name: 'Show Guide' }).click();
  await expect.poll(() => keptBy(player)).toEqual(['Guide']);
  await player.getByRole('tab', { name: 'The land' }).click();
  await show(player, 'Parties');
  await expect(player.locator('app-parties-panel').getByText('Guide')).toBeVisible();

  // Those of a patrol are never told of, whether they come from another map or are made there.
  await gm.getByRole('button', { name: '+ NPC party' }).click();
  await gm.getByRole('form', { name: 'New party' }).getByLabel('Name').fill('Patrol');
  await gm.getByRole('form', { name: 'New party' }).getByRole('button', { name: 'Add' }).click();
  await parties.getByRole('button', { name: 'Add to Patrol' }).click();
  await parties.getByRole('checkbox', { name: 'Orc (NPC)' }).check();
  await parties.getByRole('button', { name: 'Add 1' }).click();
  await expect.poll(() => keptBy(gm)).toEqual(['Guide', 'Orc']);
  await parties.getByRole('button', { name: 'New NPC' }).click();
  await parties.getByLabel('Name', { exact: true }).fill('Ogre');
  await parties.getByLabel('Count').fill('2');
  await parties.getByRole('button', { name: 'Add to Patrol', exact: true }).last().click();
  await expect.poll(async () => (await keptBy(gm)).length).toBe(4);
  await gm.getByRole('button', { name: 'Stop hiding Patrol' }).click();
  const told = JSON.stringify(await snapshotOf(player));
  expect(told).not.toContain('Orc');
  expect(told).not.toContain('Ogre');

  // Taken out, the orc stays on its own map; undone, it is in the patrol again.
  await parties.getByRole('button', { name: 'Take Orc out of Patrol' }).click();
  await expect.poll(async () => (await keptBy(gm)).length).toBe(3);
  await gm
    .locator('app-notice-card')
    .filter({ hasText: 'Orc taken out of Patrol. Still on' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect.poll(async () => (await keptBy(gm)).length).toBe(4);
});

test('the party and a patrol in the same hex are added to the map everyone is taken to, the patrol hidden', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'The Ambush');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  const code = await joinCodeOf(gm);
  await gm.keyboard.press('Escape');
  const mapId = (await snapshotOf(gm)).maps[0].id;
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByRole('menuitem', { name: 'Travel map...' }).click();
  await gm
    .locator('app-new-travel-map-dialog')
    .getByLabel('Name', { exact: true })
    .fill('The land');
  await gm.getByRole('button', { name: 'Make map' }).click();
  await expect(gm.getByRole('radiogroup', { name: 'How to paint' })).toBeVisible();
  const at = await onLand(gm);
  const click = async () => gm.mouse.click(at(2, 4).x, at(2, 4).y);
  const card = gm.locator('app-hex-card');
  const parties = gm.locator('app-parties-panel');
  await gm.waitForTimeout(300);
  await click();
  await card.getByRole('button', { name: 'Start here' }).click();
  await gm.getByRole('button', { name: 'Show The land to players' }).click();
  const player = await (await browser.newContext()).newPage();
  await player.goto(`/#/join/${code}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  const onMap = async (page: Page) =>
    (await snapshotOf(page)).maps
      .filter((m: { id: string }) => m.id === mapId)
      .flatMap((m: { tokens: { label: string }[] }) => m.tokens.map(({ label }) => label))
      .sort();

  // A PC in the party, and two orcs in a patrol, all of them on no map of their own: with nobody on another map to
  // bring, + Add opens the form for a new one.
  await show(gm, 'Parties');
  await parties.getByRole('button', { name: 'Add to The party' }).click();
  await parties.getByLabel('Name', { exact: true }).fill('Ari');
  await parties.getByRole('button', { name: 'Add to The party', exact: true }).last().click();
  await expect(parties.getByText('Ari', { exact: true }).first()).toBeVisible();
  await gm.getByRole('button', { name: '+ NPC party' }).click();
  await gm.getByRole('form', { name: 'New party' }).getByLabel('Name').fill('Patrol');
  await gm.getByRole('form', { name: 'New party' }).getByRole('button', { name: 'Add' }).click();
  await parties.getByRole('button', { name: 'Add to Patrol' }).click();
  await parties.getByLabel('Name', { exact: true }).fill('Orc');
  await parties.getByLabel('Count').fill('2');
  await parties.getByRole('button', { name: 'Add to Patrol', exact: true }).last().click();
  await click();
  await card.getByRole('button', { name: 'Start Patrol here' }).click();

  await expect(gm.locator('app-notice-card').getByText('Patrol placed here')).toBeVisible();

  // A site there, with the first map as its own. Clicked too soon after the last, it would be a double-click.
  await gm.waitForTimeout(600);
  await click();
  await card.getByRole('button', { name: '+ Site' }).click();
  const site = gm.locator('app-site-window');
  await site.getByLabel('Its own map').selectOption(mapId);
  await site.getByRole('button', { name: 'Close site' }).click();
  const here = gm.locator('app-travel-panel app-hex-details');
  await expect(here.getByLabel('Add Ari to the map')).toBeChecked();
  await expect(here.getByLabel('Add Patrol (2), hidden')).not.toBeChecked();
  await here.getByRole('button', { name: 'Take everyone there' }).click();
  await expect.poll(() => onMap(gm)).toEqual(['Ari']);
  await expect.poll(() => onMap(player)).toEqual(['Ari']);

  // The patrol was forgotten: it comes later, unseen by the players, and can be taken away again.
  await show(gm, 'Play');
  await gm.getByRole('button', { name: 'Add from the parties...' }).click();
  const dialog = gm.getByRole('dialog', { name: 'Add from the parties' });
  await dialog.getByLabel('Add Patrol (2), hidden').check();
  await dialog.getByRole('button', { name: 'Add 2' }).click();
  await expect.poll(async () => (await onMap(gm)).length).toBe(3);
  expect(await onMap(player)).toEqual(['Ari']);
  await expect(gm.getByRole('button', { name: 'Add from the parties...' })).toHaveCount(0);
  await gm
    .locator('app-notice-card')
    .filter({ hasText: '2 added to' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect.poll(() => onMap(gm)).toEqual(['Ari']);
});

test('the GM paints a land over a picture the players are never told of, with a road on the bank of a river and a site at its mouth', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'The Shore');
  await expectConnected(gm);
  await dismissGettingStarted(gm);
  const code = await joinCodeOf(gm);
  await gm.keyboard.press('Escape');

  // The hexes down follow from the picture's proportions.
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByRole('menuitem', { name: 'Travel map...' }).click();
  const dialog = gm.getByRole('dialog', { name: 'New travel map' });
  await dialog.getByLabel('Name', { exact: true }).fill('The shore');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'shore.png',
    mimeType: 'image/png',
    buffer: pngOf(700, 500),
  });
  await expect(dialog.getByRole('img', { name: 'The hexes over the picture' })).toBeVisible();
  await dialog.getByLabel('Hexes across').fill('10');
  await expect(dialog.getByLabel('Hexes down')).toHaveValue('6');
  await dialog.getByRole('button', { name: 'Make map' }).click();
  await expect(gm.getByLabel('How much of the picture shows through the land')).toBeVisible();

  const at = await onLand(gm);
  const landOf = async (page: Page) =>
    (await snapshotOf(page)).maps.find((m: { travel?: unknown }) => m.travel)?.travel;
  const inside = async (column: number, row: number) => {
    const roads = Buffer.from((await landOf(gm)).sideRoads, 'base64');
    // Three bytes a hex: the two halves of its sides, and the ways in to its middle
    return [...roads.subarray(3 * (row * 10 + column), 3 * (row * 10 + column) + 3)];
  };
  const hexHeight = at(4, 1).y - at(4, 0).y;

  // Pressed just above the lower side of a hex, the road lies inside that hex, and not in the one below.
  await show(gm, 'Paint');
  await gm.getByRole('button', { name: 'Roads', exact: true }).click();
  await gm.getByLabel('Along the sides', { exact: true }).dispatchEvent('click');
  await gm.waitForTimeout(300); // the board takes the tool a frame after the panel says so
  await gm.mouse.click(at(4, 2).x, at(4, 2).y + 0.42 * hexHeight);
  await expect.poll(async () => (await inside(4, 2))[0]).not.toBe(0);
  const [first, second, in0] = await inside(4, 2);
  expect(second).toBe(first);
  expect(in0).toBe(0);
  expect(await inside(4, 3)).toEqual([0, 0, 0]);

  // From a corner of that side it goes in to the middle.
  await gm.mouse.move(at(4, 2).x + 0.27 * hexHeight, at(4, 2).y + 0.46 * hexHeight);
  await gm.mouse.down();
  await gm.mouse.move(at(4, 2).x, at(4, 2).y, { steps: 5 });
  await gm.mouse.up();
  await expect.poll(async () => (await inside(4, 2))[2]).not.toBe(0);
  expect((await inside(4, 2)).slice(0, 2)).toEqual([first, second]);

  // Near a corner the site goes there, and the players find it with its hex, but nothing of the picture.
  await show(gm, 'Paint');
  await gm.getByRole('button', { name: 'Sites', exact: true }).click();
  await gm.waitForTimeout(300);
  await gm.mouse.click(at(4, 2).x + 0.26 * hexHeight, at(4, 2).y + 0.44 * hexHeight);
  await expect.poll(async () => (await landOf(gm)).sites[0]?.hex).toBe(24);
  expect((await landOf(gm)).sites[0].place).toBeGreaterThan(0);
  await gm.getByRole('button', { name: 'Close site' }).click();

  // While painting it is dragged to the middle of a hex and taken back, and Space held erases a hill.
  const [site] = (await landOf(gm)).sites;
  await gm.mouse.move(at(4, 2).x + 0.2 * hexHeight, at(4, 2).y + 0.36 * hexHeight);
  await gm.mouse.down();
  await gm.mouse.move(at(6, 2).x, at(6, 2).y, { steps: 5 });
  await gm.mouse.up();
  await expect.poll(async () => (await landOf(gm)).sites[0]).toMatchObject({ hex: 26, place: 0 });
  await gm.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(async () => (await landOf(gm)).sites[0])
    .toMatchObject({ hex: 24, place: site.place });
  const terrain = async () => Buffer.from((await landOf(gm)).terrain, 'base64')[2 * 10 + 8];
  const made = await terrain();
  await gm.getByRole('button', { name: 'Land', exact: true }).click();
  await gm.getByRole('button', { name: 'Hills', exact: true }).click();
  await gm.waitForTimeout(300);
  await gm.mouse.click(at(8, 2).x, at(8, 2).y);
  await expect.poll(terrain).toBe(4);
  await gm.keyboard.down('Space');
  await gm.waitForTimeout(300);
  await gm.mouse.click(at(8, 2).x, at(8, 2).y);
  await expect.poll(terrain).toBe(made);
  await gm.keyboard.up('Space');

  await show(gm, 'Travel');
  await gm.waitForTimeout(300);
  await gm.mouse.click(at(4, 2).x, at(4, 2).y);
  await gm.getByRole('button', { name: 'Start here' }).first().click();
  await gm.getByRole('button', { name: 'Show The shore to players' }).click();

  const player = await (await browser.newContext()).newPage();
  await player.goto(`/#/join/${code}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await expect.poll(async () => (await landOf(player))?.sites.length).toBe(1);
  const { picture } = await landOf(gm);
  expect(picture.imageId).toBeTruthy();
  expect(JSON.stringify(await snapshotOf(player))).not.toContain(picture.imageId);
  expect((await landOf(player)).painted).toBeFalsy();
});

test("a picture uploaded for an NPC is made the campaign's size, and the original can be had back", async ({
  page: gm,
}) => {
  await gm.goto('/');
  await createGame(gm, 'Token pictures');
  await expectConnected(gm);
  await dismissGettingStarted(gm);

  /** How large the picture of the board's NPC of the name is, and what kind, as the server has it. */
  const pictureOf = async (label: string) => {
    const me = await (await gm.request.get('/api/me')).json();
    const token = (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === label);
    if (!token?.imageId) {
      return null;
    }
    return gm.evaluate(async (url) => {
      const blob = await (await fetch(url)).blob();
      const { width, height } = await createImageBitmap(blob);
      return `${blob.type} ${width}x${height}`;
    }, `/api/sessions/${me.sessionId}/images/${token.imageId}`);
  };
  const add = async (label: string) => {
    await show(gm, 'PCs/NPCs');
    await gm.getByRole('button', { name: 'New NPC' }).click();
    await gm.getByLabel('Name', { exact: true }).fill(label);
    await gm.getByLabel('Choose token image').setInputFiles({
      name: 'orc.png',
      mimeType: 'image/png',
      buffer: pngOf(1000, 1500),
    });
    await gm.getByRole('button', { name: 'Add to board' }).click();
  };

  await add('Orc');
  await expect.poll(() => pictureOf('Orc')).toBe('image/webp 256x384');
  const notice = gm.locator('app-notice-card').filter({ hasText: 'Picture made smaller' });
  await notice.getByRole('button', { name: 'Use the original' }).click();
  await expect.poll(() => pictureOf('Orc')).toBe('image/png 1000x1500');

  // Another size for the campaign counts for the next picture.
  await gm.getByRole('button', { name: 'Campaign', exact: true }).click();
  const sizes = gm.getByRole('radiogroup', { name: 'Size of new token pictures' });
  await sizes.getByText('128 × 128').click();
  await expect
    .poll(async () => (await snapshotOf(gm)).settings.tokenPictureSize, { timeout: 10_000 })
    .toBe(128);
  await gm.goBack();
  await expectConnected(gm);
  await add('Troll');
  await expect.poll(() => pictureOf('Troll')).toBe('image/webp 128x192');
});

test('a large picture is uploaded as a smaller file of the same size in pixels, and the original can be had back', async ({
  page: gm,
}) => {
  await gm.goto('/');
  await createGame(gm, 'Large pictures');
  await expectConnected(gm);
  await dismissGettingStarted(gm);

  /** What kind of file the server has of the picture, and how large it is in pixels. */
  const kindOf = async (imageId: string | null | undefined) => {
    if (!imageId) {
      return null;
    }
    const me = await (await gm.request.get('/api/me')).json();
    return gm.evaluate(async (url) => {
      const blob = await (await fetch(url)).blob();
      const { width, height } = await createImageBitmap(blob);
      return `${blob.type} ${width}x${height}`;
    }, `/api/sessions/${me.sessionId}/images/${imageId}`);
  };
  const mapOf = async () => (await snapshotOf(gm)).maps[0];
  const mapPicture = async () => kindOf((await mapOf()).mapImageId);
  const smaller = gm.locator('app-notice-card').filter({ hasText: 'Picture made smaller' });
  const original = smaller.getByRole('button', { name: 'Use the original' });
  const uploadMap = (width: number, height: number) =>
    gm.getByLabel('Choose background image').setInputFiles({
      name: 'map.png',
      mimeType: 'image/png',
      buffer: pngOf(width, height, { packed: false }),
    });

  await show(gm, 'Map');
  // 3.6 MB is fine for a map, 6 MB is not.
  await uploadMap(1200, 1000);
  await expect.poll(mapPicture).toBe('image/png 1200x1000');
  await expect(smaller).toHaveCount(0);
  await uploadMap(2000, 1000);
  await expect.poll(mapPicture).toBe('image/jpeg 2000x1000');
  await original.click();
  await expect.poll(mapPicture).toBe('image/png 2000x1000');
  expect(await mapOf()).toMatchObject({ imageScale: 1, worldWidth: 2000, worldHeight: 1000 });

  // Lined up since, the map keeps the smaller one, and its scale.
  await uploadMap(2100, 1000);
  await expect.poll(mapPicture).toBe('image/jpeg 2100x1000');
  await gm.getByRole('slider', { name: /^Image scale/ }).fill('150');
  await expect.poll(async () => (await mapOf()).imageScale, { timeout: 10_000 }).toBe(1.5);
  await original.click();
  await expect(
    gm.locator('app-notice-card').filter({ hasText: 'The map has been changed since' }),
  ).toBeVisible();
  expect(await mapPicture()).toBe('image/jpeg 2100x1000');
  expect((await mapOf()).imageScale).toBe(1.5);

  // For a handout 1 MB is large.
  await show(gm, 'Handouts');
  await gm.getByRole('button', { name: 'Add handout' }).click();
  await gm.getByLabel('Choose handout picture').setInputFiles({
    name: 'letter.png',
    mimeType: 'image/png',
    buffer: pngOf(800, 600, { packed: false }),
  });
  const letter = async () => kindOf((await snapshotOf(gm)).handouts[0]?.imageId);
  await expect.poll(letter).toBe('image/jpeg 800x600');
  await original.click();
  await expect.poll(letter).toBe('image/png 800x600');
});

test('the GM draws a cave freehand: one wall, closed and without its loops, that a floor fills', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'Cave campaign');
  await expectConnected(page);
  await dismissGettingStarted(page);
  const walls = async () => (await boardOf(page)).walls;
  await show(page, 'Play');
  await page.getByRole('button', { name: 'Fit view' }).click();
  await show(page, 'Walls');
  await page.getByRole('button', { name: 'Freehand wall', exact: true }).click();
  await page.waitForTimeout(500); // the view moves, and the canvas has no DOM to wait on
  const box = await visibleBoard(page);
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  /** Draws with the mouse along points given from the middle of the board, and lets go when told. */
  const draw = async (points: [number, number][], letGo = true) => {
    await page.mouse.move(middle.x + points[0][0], middle.y + points[0][1]);
    await page.mouse.down();
    for (const [x, y] of points) {
      await page.mouse.move(middle.x + x, middle.y + y);
    }
    if (letGo) {
      await page.mouse.up();
    }
  };
  /** Points round a circle, from one part of a turn to another. */
  const arc = (x: number, y: number, r: number, from: number, to: number) =>
    Array.from({ length: 33 }, (_, i): [number, number] => {
      const a = 2 * Math.PI * (from + ((to - from) * i) / 32);
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    });

  // Dropped with Escape: no wall.
  await draw(arc(0, 0, 80, 0, 0.5), false);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  // Round nearly all the way: the end catches on the start.
  await draw(arc(0, 0, 100, 0, 0.99));
  await expect.poll(async () => (await walls()).length).toBe(1);
  const [cave] = await walls();
  expect([cave.x2, cave.y2]).toEqual([cave.x1, cave.y1]);
  expect(cave.bends.length).toBeGreaterThan(12);
  expect(cave.bends.length).toBeLessThan(80);

  // From the cave's wall out to the right, with a loop on the way: the loop goes, and it starts on the cave.
  await draw([[104, 0], [170, 0], ...arc(170, -25, 25, 0.25, -0.75), [240, 4]]);
  await expect.poll(async () => (await walls()).length).toBe(2);
  const passage = (await walls()).find((w: { id: string }) => w.id !== cave.id);
  const heights = [passage.y1, ...(passage.bends ?? []).filter((_: number, i: number) => i % 2)];
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(25);

  // Undone and made again, as any wall.
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await walls()).length).toBe(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await walls()).length).toBe(2);
  expect((await walls()).find((w: { id: string }) => w.id !== cave.id).bends).toEqual(
    passage.bends,
  );

  // A door in its curve, at the bottom: one Undo puts the cave back whole.
  const lines = async () =>
    (await walls()).filter((w: { kind: string }) => w.kind === 'WALL') as { id: string }[];
  await page.getByRole('button', { name: 'Door', exact: true }).click();
  await page.mouse.move(middle.x + 20, middle.y + 100);
  await page.waitForTimeout(300); // the tool is taken up as the board is drawn again
  await page.mouse.click(middle.x + 20, middle.y + 100, { delay: 80 });
  await page.mouse.move(middle.x - 20, middle.y + 100, { steps: 4 });
  await page.mouse.click(middle.x - 20, middle.y + 100, { delay: 80 });
  await expect.poll(async () => (await walls()).length).toBe(3);
  const open = (await lines()).find((w) => w.id !== passage.id) as unknown as typeof cave;
  const door = (await walls()).find((w: { kind: string }) => w.kind === 'DOOR');
  const ends = (w: typeof cave) => [`${w.x1},${w.y1}`, `${w.x2},${w.y2}`].sort();
  expect(ends(open)).toEqual(ends(door));
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(async () => (await walls()).find((w: { id: string }) => w.id === cave.id)?.bends)
    .toEqual(cave.bends);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await walls()).length).toBe(3);

  // The cave is closed, its door too: a click fills it with a floor.
  await show(page, 'Floors');
  await page.getByRole('button', { name: 'Fill a room', exact: true }).click();
  await page.mouse.move(middle.x - 10, middle.y);
  await page.waitForTimeout(300); // the tool is taken up as the board is drawn again
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.click(middle.x, middle.y, { delay: 80 });
  await expect
    .poll(async () => (await snapshotOf(page)).maps[0].floors.length, { timeout: 20_000 })
    .toBe(1);
});
