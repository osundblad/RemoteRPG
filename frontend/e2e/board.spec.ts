import { deflateSync } from 'node:zlib';
import { Browser, expect, Page, test } from '@playwright/test';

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

/** Adds a blank map with the + after the map tabs, which opens with it. */
async function addBlankMap(gm: Page) {
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByRole('menuitem', { name: 'Blank map' }).click();
}

/** Opens what players may do (the pictures after People in the top bar) and gives its box, for the GM to change. */
async function playerRules(page: Page) {
  const pill = page.getByRole('button', { name: 'What players may do' });
  if ((await pill.getAttribute('aria-expanded')) !== 'true') {
    await pill.click();
  }
  return page.getByRole('dialog', { name: 'What players may do' });
}

/** The GM picks which PCs players move: No PCs (their moves paused), Own PCs or All PCs. */
async function pcMoves(gm: Page, moves: 'No PCs' | 'Own PCs' | 'All PCs') {
  await (await playerRules(gm)).getByRole('radio', { name: moves }).check({ force: true });
}

/**
 * The person's entry in the People box: only there, as the Getting started card names players without a PC in a list
 * item of its own.
 */
function personListed(page: Page, name: string) {
  return page
    .getByRole('dialog', { name: 'People' })
    .getByRole('listitem')
    .filter({ hasText: name });
}

/**
 * Shows a section of the tools on the left or the side panel on the right, unless it is shown already. "People" is
 * the box the People button in the header opens; it is closed again before any other section is shown.
 */
async function show(page: Page, section: string) {
  const people = page.getByRole('button', { name: 'People', exact: true });
  const peopleOpen = (await people.getAttribute('aria-expanded')) === 'true';
  if (section === 'People') {
    if (!peopleOpen) {
      await people.click();
    }
    return;
  }
  if (peopleOpen) {
    await people.click();
  }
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

/**
 * The part of the board's canvas that the panels, lying over its sides, leave in sight: what the view is fitted and
 * centered in (see view-maths.ts, visibleArea), and where clicks reach the board.
 */
async function visibleBoard(page: Page) {
  const box = (await page.locator('.canvas canvas').boundingBox())!;
  const cover = await page.locator('.body').evaluate((body) => {
    const style = getComputedStyle(body);
    const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    return { left: px('--cover-left'), right: px('--cover-right') };
  });
  const width = box.width - cover.left - cover.right;
  return width < 120 ? box : { x: box.x + cover.left, y: box.y, width, height: box.height };
}

/**
 * Selects a token (or, in the Objects section, an object) and centers the page's view on it, by double-clicking it in
 * the list, and gives where it is on the screen: the middle of the board's canvas. New tokens and objects go to the
 * map's areas for them, not where anyone looks.
 */
async function centerOn(page: Page, label: string, section = 'PCs/NPCs') {
  // The GM's "Getting started" card lies over the middle of an empty board.
  const gettingStarted = page.getByRole('button', { name: "Got it, don't show this again" });
  if (await gettingStarted.isVisible()) {
    await gettingStarted.click();
  }
  await show(page, section);
  // At a person's pace: the first click may open the token's sheet, and the board is centered in the room that leaves.
  await page.getByRole('button', { name: `Select ${label}`, exact: true }).dblclick({ delay: 150 });
  // The canvas has no DOM to wait on; give the view a moment to move and draw.
  await page.waitForTimeout(500);
  const box = await visibleBoard(page);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Selects a token by clicking it on the board, centering the view on it first (which selects it too, so it is let go of
 * with a click on the board beside it), until its legend shows that it is selected. On a slow computer (CI's) the view
 * may still be moving, or a token just added not be drawn yet, when the first click lands; a click selects and never
 * deselects a token, so trying again is safe.
 */
async function selectOnBoard(page: Page, label: string, legend: string) {
  await expect(async () => {
    const at = await centerOn(page, label);
    await page.mouse.click(at.x, at.y - 150);
    await expect(page.getByTitle(legend, { exact: true })).toBeHidden({ timeout: 1000 });
    await page.mouse.click(at.x, at.y);
    await expect(page.getByTitle(legend, { exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

/**
 * Fits the board of the first map in the page's view ("Fit view"), which sets a known scale (95% of what fits the
 * board in the part of the canvas in sight, see view-maths.ts), then centers the view on a token: gives the function from a point on the
 * board to where it is on the screen. The panels on both sides lie over the canvas, so only the part between them is
 * clickable; points near the token are.
 */
async function viewAround(page: Page, label: string) {
  await show(page, 'Play');
  await page.getByRole('button', { name: 'Fit view' }).click();
  await page.waitForTimeout(300);
  const box = await visibleBoard(page);
  const snapshot = await snapshotOf(page);
  const map = snapshot.maps[0];
  const token = map.tokens.find((t: { label: string }) => t.label === label);
  const scale = Math.min(box.width / map.worldWidth, box.height / map.worldHeight) * 0.95;
  const center = await centerOn(page, label);
  return (x: number, y: number) => ({
    x: center.x + (x - token.x) * scale,
    y: center.y + (y - token.y) * scale,
  });
}

/**
 * How long a page may take to show a board it has just entered (created, joined or opened again): the first time in a
 * browser it loads the board's code (megabytes from the development server), the board and its WebSocket, which on a
 * busy CI runner took over the 5 s an expectation waits by default, alongside the other browsers of the test.
 */
const BOARD_LOAD_TIMEOUT = 20_000;

/** Waits until the page is on its board and connected. */
async function expectConnected(page: Page) {
  await expect(page.getByRole('status', { name: 'Connected' })).toBeVisible({
    timeout: BOARD_LOAD_TIMEOUT,
  });
}

/** Drags with the mouse from one point on the screen to another. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

/** Puts away the GM's "Getting started" card, which covers part of an empty board. */
async function dismissGettingStarted(gm: Page) {
  await gm.getByRole('button', { name: "Got it, don't show this again" }).click();
}

/**
 * Creates a game on the home page, its GM named Gwen: from the Game Master tools, opened first. It starts with every
 * tool on the board, ticked under Tools on the board in the create form (kept in this guest's browser).
 */
async function createGame(page: Page, name: string) {
  const tools = page.locator('details.gm-tools');
  if (!(await tools.evaluate((d) => (d as HTMLDetailsElement).open))) {
    await tools.locator(':scope > summary').click();
  }
  const form = page.locator('form.create');
  const startTools = form.locator('app-new-campaign-tools');
  await startTools.locator('summary').click(); // the fold opens: its checkboxes are hidden while it is folded
  await startTools.getByRole('checkbox', { name: 'All tools' }).check();
  await expect(startTools.locator('summary')).toContainText('Draw, Walls, Floors');
  await form.getByLabel('Campaign name').fill(name);
  await form.getByLabel('Your name').fill('Gwen');
  await form.getByRole('button', { name: /Create campaign/ }).click();
}

/** Joins the game of the code in the join card (filled in by an invite link) as a player of that name. */
async function joinAs(page: Page, name: string) {
  const form = page.locator('form.join');
  await form.getByLabel('Your name').fill(name);
  await form.getByRole('button', { name: /Join game/ }).click();
}

/** The campaign's join code, from the invite in the GM's People box (opened and closed again). */
async function joinCodeOf(gm: Page): Promise<string> {
  await gm.getByRole('button', { name: 'People', exact: true }).click();
  const code = (
    await gm.getByRole('region', { name: 'Invite players' }).locator('code').innerText()
  ).trim();
  await gm.getByRole('button', { name: 'People', exact: true }).click();
  return code;
}

test('a new campaign starts with Draw alone, and the GM turns on more tools with the +', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('details.gm-tools > summary').click();
  const form = page.locator('form.create');
  await expect(form.locator('app-new-campaign-tools summary')).toContainText(
    'Tools on the board: Draw',
  );
  await form.getByLabel('Campaign name').fill('Few tools');
  await form.getByLabel('Your name').fill('Gwen');
  await form.getByRole('button', { name: /Create campaign/ }).click();
  await expectConnected(page);

  const left = page.getByRole('toolbar', { name: 'Tool sections' });
  await expect(left.getByRole('button', { name: /section$/ })).toHaveCount(2); // Play and Draw
  await expect(left.getByRole('button', { name: 'Draw section' })).toBeVisible();
  await expect(left.getByRole('button', { name: 'Walls section' })).toHaveCount(0);

  await left.getByRole('button', { name: 'Turn on a tool' }).click();
  const menu = page.getByRole('dialog', { name: 'Turn on a tool' });
  await expect(menu.getByLabel('Also in my new campaigns')).toBeChecked();
  await menu.getByRole('button', { name: /^Walls/ }).click();
  await page.keyboard.press('Escape');
  await expect(left.getByRole('button', { name: 'Walls section' })).toBeVisible();

  // The browser keeps Walls for this guest's next campaign. (Off the board first: the home page takes a tab in a game back.)
  await page.locator('app-board-header button.who').click();
  await page.getByRole('menuitem', { name: 'Back to home' }).click();
  await expect(page.getByRole('heading', { name: 'Join a game' })).toBeVisible();
  await expect(page.locator('form.create app-new-campaign-tools summary')).toContainText(
    'Tools on the board: Draw and Walls',
  );

  // Settings, beside Help without an account, opens on them, for no campaign.
  await page.locator('nav.corner').getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('tab', { name: 'New campaigns' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('checkbox', { name: /^Walls/ })).toBeChecked();
  await expect(page.getByText('What is set up for the whole campaign')).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to the home page' }).click();
  await expect(page.getByRole('heading', { name: 'Join a game' })).toBeVisible();
});

test('the Getting started card leaves the PCs the GM adds in sight', async ({ page }) => {
  await page.goto('/');
  await createGame(page, 'Card and PCs');
  await expectConnected(page);
  const card = page.getByRole('region', { name: 'Getting started' });
  await card.getByRole('button', { name: '+ PC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Alice');
  await page.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(1);

  // Where the new PC is on the screen, with the board fitted and centered in sight (see viewAround).
  await show(page, 'Play');
  await page.getByRole('button', { name: 'Fit view' }).click();
  await page.waitForTimeout(300);
  const box = await visibleBoard(page);
  const map = (await snapshotOf(page)).maps[0];
  const scale = Math.min(box.width / map.worldWidth, box.height / map.worldHeight) * 0.95;
  const pc = {
    x: box.x + box.width / 2 + (map.tokens[0].x - (map.originX + map.worldWidth / 2)) * scale,
    y: box.y + box.height / 2 + (map.tokens[0].y - (map.originY + map.worldHeight / 2)) * scale,
  };
  const over = (await card.boundingBox())!;
  const covered =
    pc.x >= over.x && pc.x <= over.x + over.width && pc.y >= over.y && pc.y <= over.y + over.height;
  expect(covered, `the PC at ${JSON.stringify(pc)}, the card at ${JSON.stringify(over)}`).toBe(
    false,
  );
});

test('the board opens the help in one tab of its own, whose Board closes it and shows the game again', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await createGame(page, 'Help tab');
  await expectConnected(page);

  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  const help = await opened;
  await expect(help.getByRole('heading', { name: "I'm a player" })).toBeVisible();
  expect(await help.evaluate(() => window.opener === null)).toBe(true); // no handle on the board, as rel="noopener" gave
  // Another link of the board's goes to the same help tab, not a new one.
  await page
    .getByRole('region', { name: 'Getting started' })
    .getByRole('link', { name: 'step-by-step guides' })
    .click();
  await expect(help).toHaveURL(/#\/guide$/);
  expect(context.pages()).toHaveLength(2);
  expect(await help.evaluate(() => window.opener === null)).toBe(true);

  // Its way back is Board, which closes the tab rather than opening a second board in it.
  const board = help.getByRole('button', { name: 'Back to the board (closes this tab)' }).first();
  await expect(board).toHaveText('Board');
  await expect(help.getByRole('link', { name: 'Back to the home page' })).toHaveCount(0);
  const closed = help.waitForEvent('close');
  // The click closes the tab, which may happen before Playwright has finished the click: only then is its error
  // expected.
  await board.click().catch((error: unknown) => {
    if (!help.isClosed()) {
      throw error;
    }
  });
  await closed;
  expect(context.pages()).toEqual([page]);
  await expectConnected(page);
});

test('a GM alone tries the board on their own from the Getting started card, then gets ready for players', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'On my own');
  await expectConnected(page);
  const card = page.getByRole('region', { name: 'Getting started' });
  const explore = card.getByRole('button', { name: /Try it on my own/ });
  await expect(explore).toHaveAttribute('aria-expanded', 'false');
  await expect(explore).toContainText('0 of 3');
  await expect(card.getByText('Invite the players')).toHaveCount(0);

  await explore.click();
  // Walls is on in this campaign (all tools were ticked): Open Walls shows its section.
  await card.getByRole('button', { name: 'Open Walls' }).click();
  await expect(page.getByRole('button', { name: 'Walls section', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // The player view hides the card; back in the GM view, it has ticked that step.
  await card.getByRole('button', { name: 'Open Player view' }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to GM view' }).click();
  await expect(explore).toContainText('1 of 3');
  await expect(card.getByRole('button', { name: 'See it as your players, done' })).toBeVisible();

  // Skipping the map leaves the PCs and NPCs; Ready for players then shows the steps for inviting them.
  await card.locator('[data-step="map"]').getByRole('button', { name: 'Skip' }).click();
  await expect(card.getByRole('button', { name: 'Put a map on the board, skipped' })).toBeVisible();
  await card.getByRole('button', { name: 'Ready for players' }).click();
  await expect(card.getByText('Invite the players')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Open People' })).toBeFocused();
  await card.getByRole('button', { name: 'Not yet' }).click();
  await expect(card.getByRole('button', { name: 'Ready for players' })).toBeFocused();
});

/**
 * A campaign with its GM and a player, Alice, who joined through the invite link, each in a browser of their own. New
 * campaigns let players move all PCs, add PCs and draw; the GM has taken that away, for a test to show each rule.
 */
async function gmAndAlice(browser: Browser, campaign: string) {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await createGame(gm, campaign);
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);

  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await show(gm, 'People');
  await expect(personListed(gm, 'Alice')).toBeVisible();

  await pcMoves(gm, 'Own PCs');
  const rules = await playerRules(gm);
  await rules.getByLabel('Players can add PCs').uncheck();
  await rules.getByLabel('Players can draw').uncheck();
  await gm.keyboard.press('Escape');
  await expect
    .poll(async () => (await boardOf(player)).settings)
    .toMatchObject({ playersMoveAnyPc: false, playersAddTokens: false, playersDraw: false });

  const close = async () => {
    await gmContext.close();
    await playerContext.close();
  };
  return { gm, player, close };
}

test('players get no GM controls, and the sections beside the board open, hide and change places', async ({
  browser,
}) => {
  const { gm, player, close } = await gmAndAlice(browser, 'Sections');

  // Players get no GM controls.
  await expect(player.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0); // a rule
  await expect(player.getByRole('button', { name: 'Erase drawings', exact: true })).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Wall', exact: true })).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Clear all drawings' })).toHaveCount(0);

  // The right-hand panel shows one section at a time, picked with the icons on its edge.
  await show(gm, 'Map');
  const rules = await playerRules(gm);
  const tokensIcon = gm.getByRole('button', { name: 'PCs/NPCs section' });
  await tokensIcon.click();
  await expect(tokensIcon).toHaveAttribute('aria-pressed', 'true');
  await expect(rules).toHaveCount(0); // a click elsewhere puts the rules away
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
  const mapIcon = gm.getByRole('button', { name: 'Map section', exact: true });
  const top = async (icon: typeof mapIcon) => (await icon.boundingBox())!.y;
  expect(await top(tokensIcon)).toBeGreaterThan(await top(mapIcon));
  await tokensIcon.dragTo(mapIcon, { targetPosition: { x: 10, y: 2 } });
  await expect.poll(async () => (await top(tokensIcon)) < (await top(mapIcon))).toBe(true);
  await gm.reload();
  await expectConnected(gm);
  await expect.poll(async () => (await top(tokensIcon)) < (await top(mapIcon))).toBe(true);
  await expect(tokensIcon).toHaveAttribute('aria-pressed', 'true'); // the section shown is remembered too
  await tokensIcon.press('Alt+ArrowDown');
  await expect.poll(async () => (await top(tokensIcon)) > (await top(mapIcon))).toBe(true);

  // The tools on the left work the same way: Play comes first, the drawing tools are under Draw. Play is pinned
  // (kept in view above the other sections) to begin with, so Move stays while Draw is shown.
  const drawIcon = gm.getByRole('button', { name: 'Draw section' });
  await expect(gm.getByRole('button', { name: 'Move', exact: true })).toBeVisible();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
  await drawIcon.click();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toBeVisible();
  await expect(gm.getByRole('button', { name: 'Move', exact: true })).toBeVisible();
  // Its icon takes up the section's tool used last, the pen when none was.
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toHaveClass(/\bactive\b/);
  await drawIcon.click();
  await expect(gm.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
  await show(gm, 'Play');
  // Hiding Draw keeps the pen: the GM takes Move again, as the clicks on the board below select tokens.
  const move = gm.getByRole('button', { name: 'Move', exact: true });
  await move.click();
  await expect(move).toHaveClass(/\bactive\b/);

  await close();
});

test('a player moves their own PC, and one the GM hands them, but no NPC', async ({ browser }) => {
  const { gm, player, close } = await gmAndAlice(browser, 'Own PCs');

  // GM adds Alice's PC token and an NPC.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  // "Controlled by" defaults to the first player, so Alice owns the token without further clicks.
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'New NPC' }).click();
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

  // The player can only grab their own PC token: dragging the goblin leaves it where it is.
  await dismissGettingStarted(gm);
  const before = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Alice');
  const goblinBefore = (await boardOf(player)).tokens.find(
    (t: { label: string }) => t.label === 'Goblin',
  );

  const atGoblin = await centerOn(player, 'Goblin');
  await player.mouse.move(atGoblin.x, atGoblin.y);
  await player.mouse.down();
  await player.mouse.move(atGoblin.x + 120, atGoblin.y + 80, { steps: 12 });
  await player.mouse.up();
  const atAlice = await centerOn(player, 'Alice');
  await player.mouse.move(atAlice.x, atAlice.y);
  await player.mouse.down();
  await player.mouse.move(atAlice.x + 120, atAlice.y + 80, { steps: 12 });
  await player.mouse.up();

  await expect
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Alice').x,
    )
    .toBeGreaterThan(before.x + 50);
  const goblin = (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Goblin');
  expect(goblin.x).toBe(goblinBefore.x); // the NPC did not move

  // A PC token nobody controls cannot be moved by a player; the GM can hand it over afterwards.
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Spare');
  await gm.getByLabel('Controlled by').selectOption({ label: 'Nobody (GM only)' });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(3);
  const spare = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Spare');
  expect(spare.ownerParticipantId).toBeNull();

  // GM selects the spare token on the board and hands it to Alice, who can then drag it.
  await selectOnBoard(gm, 'Spare', 'Spare (PC): double-click to edit');
  await gm.locator('app-selected-token-panel').getByRole('button', { name: 'Edit Spare' }).click();
  await gm.getByLabel('Controlled by').selectOption({ label: 'Alice' });
  await expect
    .poll(
      async () =>
        (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Spare')
          .ownerParticipantId,
    )
    .not.toBeNull();
  const atSpare = await centerOn(player, 'Spare');
  await player.mouse.move(atSpare.x, atSpare.y);
  await player.mouse.down();
  // To the right: new PCs start in the PC area at the board's left edge.
  await player.mouse.move(atSpare.x + 150, atSpare.y + 120, { steps: 12 });
  await player.mouse.up();
  await expect
    .poll(
      async () => (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Spare').x,
    )
    .toBeGreaterThan(spare.x + 50);

  await close();
});

test('the GM lets players move all PCs, pauses their moves, and lets them add PCs', async ({
  browser,
}) => {
  const { gm, player, close } = await gmAndAlice(browser, 'All PCs');

  // With All PCs on, a player can also move a PC token nobody gave them.
  await dismissGettingStarted(gm);
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await expect(gm.getByRole('group', { name: 'New PC' })).toBeVisible();
  await gm.getByLabel('Name', { exact: true }).fill('Free');
  await gm.getByLabel('Controlled by').selectOption({ label: 'Nobody (GM only)' });
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  const free = (await boardOf(player)).tokens.find((t: { label: string }) => t.label === 'Free');
  await pcMoves(gm, 'All PCs');
  await gm.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(player)).settings.playersMoveAnyPc).toBe(true);
  const freeX = async () =>
    (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Free').x;
  const dragFree = async () => {
    const at = await centerOn(player, 'Free');
    await player.mouse.move(at.x, at.y);
    await player.mouse.down();
    await player.mouse.move(at.x + 100, at.y - 100, { steps: 10 });
    await player.mouse.up();
  };
  await dragFree();
  await expect.poll(freeX).toBeGreaterThan(free.x + 50);

  // With the players' moves paused (No PCs), the PC stays put, and the player is told why.
  await pcMoves(gm, 'No PCs');
  await gm.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(player)).settings.playersFrozen).toBe(true);
  const pausedAt = await freeX();
  await dragFree();
  await expect(
    player
      .locator('app-notice-card')
      .getByText(/paused the players' moves/)
      .first(),
  ).toBeVisible();
  expect(await freeX()).toBe(pausedAt);
  await pcMoves(gm, 'All PCs');
  await gm.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(player)).settings.playersFrozen).toBe(false);

  // Players cannot add tokens until the GM allows it; then the token is theirs automatically.
  await expect(player.getByRole('button', { name: 'New PC' })).toHaveCount(0);
  await (await playerRules(gm)).getByLabel('Players can add PCs').check();
  await gm.keyboard.press('Escape');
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

  await close();
});

test('GM and player draw on a shared board, and each erases and clears what they may', async ({
  browser,
}) => {
  const { gm, player, close } = await gmAndAlice(browser, 'Drawings');
  await dismissGettingStarted(gm);
  const box = await visibleBoard(player);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  // The GM has a tab bar above the board that the player may not have, so the centers differ.
  const gmBox = await visibleBoard(gm);
  const gx = gmBox.x + gmBox.width / 2;
  const gy = gmBox.y + gmBox.height / 2;

  // GM draws a line; the player receives it.
  await show(gm, 'Draw');
  await gm.getByRole('button', { name: 'Draw', exact: true }).click();
  await gm.mouse.move(gx - 200, gy - 150);
  await gm.mouse.down();
  await gm.mouse.move(gx - 100, gy - 100, { steps: 8 });
  await gm.mouse.up();
  await expect.poll(async () => (await boardOf(player)).strokes.length).toBe(1);

  // Players can draw too; their drawings are marked as theirs.
  await (await playerRules(gm)).getByLabel('Players can draw').check();
  await gm.keyboard.press('Escape');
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

  // Clearing asks for confirmation first; canceling keeps the drawing.
  await clearPlayers.click();
  await expect(player.getByRole('dialog')).toContainText('Clear player drawings?');
  await player.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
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

  await close();
});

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
  await createGame(gm, 'Rejoin campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await show(gm, 'People');
  await expect(personListed(gm, 'Alice')).toBeVisible();
  const alice = await meOf(player);

  // The GM gives Alice a PC ("Controlled by" defaults to the first player).
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Aria');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  expect((await boardOf(player)).tokens[0].ownerParticipantId).toBe(alice.participantId);

  // Alice closes the tab and comes back in a new one with just the code: the form remembers her.
  await player.close();
  const again = await playerContext.newPage();
  await again.goto('/');
  await expect(again.getByRole('heading', { name: 'Join a game' })).toBeVisible();
  await again.getByLabel('Invitation code').fill(joinCode);
  await expect(again.getByText('Welcome back!')).toBeVisible();
  await expect(again.locator('form.join').getByLabel('Your name')).toHaveValue('Alice');
  await again.getByRole('button', { name: /Join game/ }).click();
  await expectConnected(again);
  expect((await meOf(again)).participantId).toBe(alice.participantId);
  expect((await boardOf(again)).tokens[0].ownerParticipantId).toBe(alice.participantId);

  // She has this browser forget her, so the next person at a shared computer cannot come back as her; and a
  // different code is a different game anyway: nothing is offered.
  await again.locator('app-board-header button.who').click();
  await again.getByRole('menuitem', { name: 'Forget me on this computer...' }).click();
  await again.getByRole('button', { name: 'Forget me', exact: true }).click();
  await expect(again.getByRole('heading', { name: 'Join a game' })).toBeVisible();
  await again.getByLabel('Invitation code').fill('NOSUCHGM');
  await expect(again.getByText('Welcome back!')).toHaveCount(0);
  await again.getByLabel('Invitation code').fill(joinCode);
  await expect(again.getByText('Welcome back!')).toHaveCount(0);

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
  await expect(phone.locator('form.join').getByLabel('Your name')).toHaveValue('Alice');
  await phone.getByRole('button', { name: /Join game/ }).click();
  await expectConnected(phone);
  expect((await meOf(phone)).participantId).toBe(alice.participantId);
  expect((await boardOf(phone)).tokens[0].ownerParticipantId).toBe(alice.participantId);
  expect((await boardOf(gm)).participants).toHaveLength(2); // Gwen and Alice, nobody twice

  // Players only get a link for themselves.
  await show(phone, 'People');
  await expect(phone.getByRole('button', { name: /^Rejoin link for/ })).toHaveText(['Rejoin link']);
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

test('the GM batch-adds NPCs by range, edits a token, and copies tokens between maps', async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await createGame(gm, 'Token campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);

  // A name like "Orc [2-4]" adds one NPC per number in the range.
  await gm.getByRole('button', { name: 'New NPC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Orc [2-4]');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(gm)).tokens.length).toBe(3);
  const orcNames = (await boardOf(gm)).tokens.map((t: { label: string }) => t.label).sort();
  expect(orcNames).toEqual(['Orc 2', 'Orc 3', 'Orc 4']);

  // Selecting an orc in the Tokens list only shows it; its edit button opens the editor, where the GM gives it a name.
  // Its Markdown description is the character's, written in its sheet.
  await expect(gm.getByRole('list', { name: 'NPCs' }).getByRole('listitem')).toHaveCount(3);
  await gm.getByRole('button', { name: 'Select Orc 2' }).click();
  await expect(gm.locator('app-selected-token-panel')).toContainText('No description.');
  await expect(gm.getByLabel('Name', { exact: true })).toHaveCount(0);
  await gm.locator('app-selected-token-panel').getByRole('button', { name: 'Edit Orc 2' }).click();
  await expect(gm.getByText('Edit Orc 2 (NPC)')).toBeVisible();
  await gm.getByLabel('Name', { exact: true }).fill('Orc boss');
  await gm.getByLabel('Name', { exact: true }).blur();
  await gm.getByRole('button', { name: 'Done', exact: true }).click();
  await gm.getByRole('button', { name: 'Edit sheet', exact: true }).click();
  await gm
    .getByRole('group', { name: 'Edit sheet' })
    .getByLabel('Description')
    .fill('Hates the **party**');
  await gm.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(
      async () =>
        (await boardOf(gm)).tokens.find((t: { label: string }) => t.label === 'Orc boss')
          ?.description,
      { timeout: 10_000 },
    )
    .toBe('Hates the **party**');
  await expect(gm.locator('strong').filter({ hasText: 'party' }).first()).toBeVisible();

  // Once revealed (fog is off on the first map) the player sees the token and its description, formatted, both when
  // selecting it and when hovering it in the list, with who controls it under its name. It is not theirs to edit.
  await gm.getByRole('button', { name: 'Reveal Orc boss' }).click();
  await expect
    .poll(async () => (await boardOf(player)).tokens.map((t: { label: string }) => t.label))
    .toEqual(['Orc boss']);
  await player.getByRole('button', { name: 'Select Orc boss' }).click();
  await expect(player.locator('app-selected-token-panel strong')).toHaveText('party');
  await expect(player.getByRole('button', { name: 'Edit Orc boss' })).toHaveCount(0);
  await player.getByRole('button', { name: 'Select Orc boss' }).hover();
  await expect(player.getByRole('tooltip').filter({ hasText: 'Hates the party' })).toBeVisible();
  await expect(
    player
      .getByRole('tooltip')
      .filter({ hasText: 'Orc boss' })
      .filter({ hasText: 'Controlled by GM' }),
  ).toBeVisible();

  // On a second map, the GM copies the orcs over from the first one. With a single map there was nothing to copy.
  await expect(gm.getByRole('button', { name: 'Copy from map' })).toBeDisabled();
  await addBlankMap(gm);
  await expect(gm.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  await gm.getByRole('button', { name: 'Copy from map' }).click();
  await expect(gm.getByText('Copy from other maps', { exact: true })).toBeVisible();
  await expect(gm.getByRole('button', { name: 'Add to board' })).toHaveCount(0);
  // The renamed orc (which used to be "Orc 2") and one plain orc are copied over.
  await gm.getByRole('checkbox', { name: /Orc boss/ }).check();
  await gm.getByRole('checkbox', { name: /Orc 3/ }).check();
  await gm.getByRole('button', { name: 'Copy to this map' }).click();
  await expect
    .poll(async () => (await snapshotOf(gm)).maps[1].tokens.length, { timeout: 10_000 })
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
  await createGame(gm, 'Player edit campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await show(gm, 'People');
  await expect(personListed(gm, 'Alice')).toBeVisible();

  // The GM gives Alice a PC token, which is controlled by her by default.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);

  // Alice selects her token, and its edit button opens the editor for her.
  await selectOnBoard(player, 'Alice', 'Alice (PC): double-click to edit');
  await player
    .locator('app-selected-token-panel')
    .getByRole('button', { name: 'Edit Alice' })
    .click();

  // She gets name, color and image, but none of the GM-only controls.
  await expect(player.locator('app-selected-token-panel').getByLabel('Color')).toBeVisible();
  await expect(player.getByText('Image', { exact: true })).toBeVisible();
  await expect(player.getByLabel('Controlled by')).toHaveCount(0);

  // Renaming her own token and describing her character (in its sheet) sticks, and the GM sees it.
  await player.getByLabel('Name', { exact: true }).fill('Sir Alice');
  await player.getByLabel('Name', { exact: true }).blur();
  await player.getByRole('button', { name: 'Done' }).click();
  await player.getByRole('button', { name: 'Edit sheet', exact: true }).click();
  await player
    .getByRole('group', { name: 'Edit sheet' })
    .getByLabel('Description')
    .fill('A *sneaky* knight');
  await player.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(async () => (await boardOf(gm)).tokens[0], { timeout: 10_000 })
    .toMatchObject({ label: 'Sir Alice', description: 'A *sneaky* knight' });
  await gm.getByRole('button', { name: 'Select Sir Alice' }).hover();
  await expect(gm.getByRole('tooltip').filter({ hasText: 'A sneaky knight' })).toBeVisible();
  await expect(
    gm
      .getByRole('tooltip')
      .filter({ hasText: 'Sir Alice' })
      .filter({ hasText: 'Controlled by Alice' }),
  ).toBeVisible();
  await gm.mouse.move(0, 0);

  // A revealed object shows up in her Objects list, with its description when she hovers it.
  await show(gm, 'Objects');
  await gm.getByRole('button', { name: 'New object' }).click();
  await gm.locator('app-object-panel').getByLabel('Name', { exact: true }).fill('Chest');
  await gm.locator('app-object-panel').getByRole('button', { name: 'Add to board' }).click();
  await gm.getByRole('button', { name: 'Select Chest' }).hover();
  await gm.getByRole('button', { name: 'Edit Chest' }).click();
  // In the editor: until it opens, the form for new objects is still there, with a description of its own.
  const chestDescription = gm.locator('app-object-editor').getByLabel('Description');
  await chestDescription.fill('Locked tight');
  await chestDescription.blur();
  await gm.getByRole('button', { name: 'Reveal Chest' }).click();
  await gm.locator('app-object-panel').getByRole('button', { name: 'Done' }).click();
  await show(player, 'Objects');
  const chestRow = player.getByRole('list', { name: 'Objects' }).getByRole('listitem');
  await expect(chestRow).toHaveText('Chest');
  await player.getByRole('button', { name: 'Select Chest' }).hover();
  await expect(player.getByRole('tooltip')).toHaveText('Locked tight');
  await expect(player.getByRole('button', { name: 'Edit Chest' })).toHaveCount(0);
  await player.mouse.move(0, 0);

  // While players may add tokens, she may also delete her own from the list.
  await (await playerRules(gm)).getByLabel('Players can add PCs').check();
  await gm.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(player)).settings.playersAddTokens).toBe(true);
  await show(player, 'PCs/NPCs');
  // It goes at once, with Undo offered to bring it back.
  await player.getByRole('button', { name: 'Select Sir Alice' }).hover();
  await player.getByRole('button', { name: 'Delete Sir Alice' }).click();
  await expect.poll(async () => (await boardOf(gm)).tokens.length).toBe(0);
  await expect(player.locator('app-notice-card').getByText('Sir Alice deleted')).toBeVisible();
  await player.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await boardOf(gm)).tokens.length).toBe(1);

  // The selected token goes with Ctrl+Delete (Cmd+Delete on a Mac) too.
  await player.getByRole('button', { name: 'Select Sir Alice' }).click();
  await player.keyboard.press('ControlOrMeta+Delete');
  await expect.poll(async () => (await boardOf(gm)).tokens.length).toBe(0);

  // Without that permission the button is gone.
  await show(gm, 'PCs/NPCs');
  const newPc = gm.getByRole('button', { name: 'New PC' });
  if ((await newPc.getAttribute('aria-pressed')) !== 'true') {
    await newPc.click();
  }
  await expect(gm.getByRole('group', { name: 'New PC' })).toBeVisible();
  await gm.getByLabel('Name', { exact: true }).fill('Alice');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  await (await playerRules(gm)).getByLabel('Players can add PCs').uncheck();
  await gm.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(player)).settings.playersAddTokens).toBe(false);
  await selectOnBoard(player, 'Alice', 'Alice (PC): double-click to edit');
  await expect(player.getByRole('button', { name: 'Delete Alice' })).toHaveCount(0);

  // The GM deletes from the token list too.
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'Select Alice' }).hover();
  await gm.getByRole('button', { name: 'Delete Alice' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(0);

  await gmContext.close();
  await playerContext.close();
});

test('the GM drags an object, also under the fog of war', async ({ page }) => {
  await page.goto('/');
  await createGame(page, 'Object campaign');
  await expectConnected(page);
  await show(page, 'Map');
  await page.getByRole('checkbox', { name: 'Fog of war', exact: true }).check();

  await show(page, 'Objects');
  await page.getByRole('button', { name: 'New object' }).click();
  await page
    .getByLabel('Choose object image')
    .setInputFiles({ name: 'table.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
  await page.getByRole('button', { name: 'Add to board' }).click();
  const object = async () => (await snapshotOf(page)).maps[0].objects[0];
  await expect.poll(async () => (await object())?.x).toBeDefined();
  const before = await object();

  const atTable = await centerOn(page, 'table', 'Objects');
  await drag(page, atTable, { x: atTable.x + 120, y: atTable.y + 80 });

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

  // Holding R makes the whole object a rotate handle: grabbed right of its center and swept to below it with Alt held
  // (15° steps), it turns a quarter clockwise.
  const chest = async () =>
    (await snapshotOf(page)).maps[0].objects.find((o: { name: string }) => o.name === 'chest');
  const chestBefore = await chest();
  const { x: cx, y: cy } = await centerOn(page, 'chest', 'Objects');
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
  expect((await chest()).x).toBe(chestBefore.x);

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
  await createGame(page, 'Turning campaign');
  await expectConnected(page);

  await page.getByRole('button', { name: 'New NPC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Goblin');
  await page.getByRole('button', { name: 'Add to board' }).click();
  const goblin = async () => (await boardOf(page)).tokens[0];
  await expect.poll(async () => (await goblin())?.x).toBeDefined();
  const before = await goblin();
  expect(before.rotation).toBe(0);

  // Holding R makes the whole token a rotate handle: grabbed right of its center and swept to below it with Alt held
  // (15° steps), it turns a quarter clockwise and stays put.
  const { x: cx, y: cy } = await centerOn(page, 'Goblin');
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

test('a window over the board keeps the pointer from the tokens beneath it', async ({ page }) => {
  await page.goto('/');
  await createGame(page, 'Window campaign');
  await expectConnected(page);

  // Hit points on, so that Ctrl+click on a token opens its hit point figure.
  await page.goto('/#/campaign');
  const hitPoints = page.locator('details', {
    has: page.getByRole('heading', { name: 'Hit points' }),
  });
  if (!(await hitPoints.evaluate((d) => (d as HTMLDetailsElement).open))) {
    await hitPoints.locator('summary').click();
  }
  await hitPoints.getByLabel('Track hit points').check();
  const save = hitPoints.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(save).toBeDisabled();
  await page.goto('/#/board');
  await expectConnected(page);

  await page.getByRole('button', { name: 'New NPC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Goblin');
  await page.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(page)).tokens[0]?.x).toBeDefined();
  const tip = page.getByRole('tooltip').filter({ hasText: 'Goblin' });

  // On the board, the token shows its tip.
  const at = await centerOn(page, 'Goblin');
  await page.mouse.move(at.x - 150, at.y);
  await page.mouse.move(at.x, at.y, { steps: 5 });
  await expect(tip).toBeVisible();

  // Its hit point figure opens beside it, and is dragged by its title over it.
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up('ControlOrMeta');
  const figure = page.getByRole('dialog', { name: 'Hit points of Goblin' });
  // Once the sheet is in, the figure grows with it, and a moment later centers on the token again: only then does its
  // title bar stay where it is, to be dragged by.
  await expect(figure).toContainText('No max hit points');
  await expect
    .poll(async () => {
      const box = (await figure.boundingBox())!;
      return Math.abs(box.y + box.height / 2 - at.y);
    })
    .toBeLessThan(3);
  const title = (await figure.locator('header').boundingBox())!;
  await drag(page, { x: title.x + 30, y: title.y + title.height / 2 }, { x: at.x, y: at.y - 40 });
  const covered = () =>
    page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('[role="dialog"]') !== null,
      [at.x, at.y],
    );
  await expect.poll(covered).toBe(true);

  // Over the figure, the token beneath it is not hovered: no tip, however the pointer moves there.
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 5 });
  await page.mouse.move(at.x, at.y, { steps: 5 });
  await page.waitForTimeout(300);
  await expect(tip).toHaveCount(0);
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

test('Ctrl+Z takes away the NPCs just added as one step, saying so, and the notice puts them back with their ids', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'Undo adds campaign');
  await expectConnected(page);
  // A wall drawn first, as the step before the add.
  const box = await visibleBoard(page);
  await show(page, 'Walls');
  await page.getByRole('button', { name: 'Wall', exact: true }).click();
  await page.waitForTimeout(500);
  // On the left of the board, clear of the Getting started card.
  await page.mouse.click(box.x + 60, box.y + box.height / 2);
  await page.mouse.click(box.x + 300, box.y + box.height / 2);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await boardOf(page)).walls.length).toBe(1);
  const card = page.getByRole('region', { name: 'Getting started' });
  await card.getByRole('button', { name: '+ NPC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Orc [1-3]');
  await page.getByRole('button', { name: 'Add to board' }).click();
  const tokens = async () =>
    (await boardOf(page)).tokens
      .map((t: { id: string; label: string }) => `${t.label}:${t.id}`)
      .sort();
  await expect.poll(tokens).toHaveLength(3);
  const added = await tokens();
  await dismissGettingStarted(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // Ctrl+Z undoes the add, not the wall before it.
  await page.waitForTimeout(500);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(tokens).toEqual([]);
  expect((await boardOf(page)).walls).toHaveLength(1);
  const notice = page.locator('app-notice-card').filter({ hasText: /^Orc 1\u20133 removed/ });
  await expect(notice).toBeVisible();

  await notice.getByRole('button', { name: 'Redo' }).click();
  await expect.poll(tokens).toEqual(added);
  await expect(notice).toHaveCount(0);
  // The same card offers the way back again.
  await expect(
    page.locator('app-notice-card').filter({ hasText: 'Undone: Orc 1\u20133 removed' }),
  ).toBeVisible();

  // Taken away again, and put back with Ctrl+Shift+Z.
  await page.waitForTimeout(500);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(tokens).toEqual([]);
  await page.waitForTimeout(500);
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect.poll(tokens).toEqual(added);
});

test('Ctrl+Shift+Z redoes what Ctrl+Z undid: walls drawn, a door, an erase and a deletion, with their own ids', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'Redo campaign');
  await expectConnected(page);
  await dismissGettingStarted(page);
  const box = await visibleBoard(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const walls = async () =>
    (await boardOf(page)).walls
      .map((w: { id: string; kind: string }) => `${w.kind}:${w.id}`)
      .sort();
  // The page first gets the server's events for what was just done: a step on something it does not have yet is
  // skipped, as one on something gone since.
  const undo = async () => {
    await page.waitForTimeout(500);
    await page.keyboard.press('ControlOrMeta+z');
  };
  const redo = async () => {
    await page.waitForTimeout(500);
    await page.keyboard.press('ControlOrMeta+Shift+Z');
  };

  // A wall drawn, undone and redone: the server puts the same wall back.
  await show(page, 'Walls');
  await page.getByRole('button', { name: 'Wall', exact: true }).click();
  await page.waitForTimeout(500);
  await page.mouse.click(cx - 150, cy);
  await page.mouse.click(cx + 150, cy);
  await page.keyboard.press('Escape');
  await expect.poll(walls).toHaveLength(1);
  const drawn = await walls();
  await undo();
  await expect.poll(walls).toEqual([]);
  await redo();
  await expect.poll(walls).toEqual(drawn);
  await redo(); // nothing more to redo
  await undo();
  await expect.poll(walls).toEqual([]);
  await redo();
  await expect.poll(walls).toEqual(drawn);

  // A door along it cuts it; undone, the wall is whole again; redone, the door cuts it again.
  await page.getByRole('button', { name: 'Door', exact: true }).click();
  await page.waitForTimeout(300);
  await page.mouse.click(cx - 35, cy);
  await page.mouse.click(cx + 35, cy);
  await page.keyboard.press('Escape');
  await expect.poll(walls).toHaveLength(3);
  await undo();
  await expect.poll(walls).toEqual(drawn);
  await redo();
  await expect
    .poll(async () => (await walls()).filter((w: string) => w.startsWith('DOOR')).length)
    .toBe(1);
  await expect.poll(walls).toHaveLength(3);
  const cut = await walls();

  // The eraser takes a piece; undone, it is back; redone, it goes again.
  await page.waitForTimeout(500);
  await page.keyboard.down('Space');
  await page.mouse.move(cx - 110, cy + 2);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect.poll(walls).toHaveLength(2);
  const erased = await walls();
  await undo();
  await expect.poll(walls).toEqual(cut);
  await redo();
  await expect.poll(walls).toEqual(erased);

  // A PC deleted: Ctrl+Z brings it back, Ctrl+Shift+Z deletes it again, Ctrl+Z brings the same PC back once more.
  await show(page, 'PCs/NPCs');
  const newPc = page.getByRole('button', { name: 'New PC' });
  if ((await newPc.getAttribute('aria-pressed')) !== 'true') {
    await newPc.click();
  }
  await page.getByLabel('Name', { exact: true }).fill('Alice');
  await page.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(1);
  const [alice] = (await boardOf(page)).tokens;
  await page.getByRole('button', { name: 'Select Alice' }).hover();
  await page.getByRole('button', { name: 'Delete Alice' }).click();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(0);
  await undo();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(1);
  await redo();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(0);
  await undo();
  await expect
    .poll(async () => (await boardOf(page)).tokens.map((t: { id: string }) => t.id))
    .toEqual([alice.id]);

  // The notice goes back and forth too: deleted, Undo, Redo, Undo.
  const card = page.locator('app-notice-card');
  await page.getByRole('button', { name: 'Select Alice' }).hover();
  await page.getByRole('button', { name: 'Delete Alice' }).click();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(0);
  await card
    .filter({ hasText: /^Alice deleted/ })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(1);
  await card
    .filter({ hasText: 'Undone: Alice deleted' })
    .getByRole('button', { name: 'Redo' })
    .click();
  await expect.poll(async () => (await boardOf(page)).tokens.length).toBe(0);
  await card
    .filter({ hasText: /^Alice deleted/ })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect
    .poll(async () => (await boardOf(page)).tokens.map((t: { id: string }) => t.id))
    .toEqual([alice.id]);
});

test('an object needs no image: it is a plain shape', async ({ page }) => {
  await page.goto('/');
  await createGame(page, 'Object campaign');
  await expectConnected(page);

  await show(page, 'Objects');
  await page.getByRole('button', { name: 'New object' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Pillar');
  // The object's shape, not the Circle area template of the Play section.
  await page.getByRole('radio', { name: 'Circle', exact: true }).check();
  await page.getByRole('button', { name: 'Add to board' }).click();

  const object = async () => (await snapshotOf(page)).maps[0].objects[0];
  await expect.poll(async () => (await object())?.name).toBe('Pillar');
  expect(await object()).toMatchObject({ imageId: null, round: true });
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

test('Alt lands dragged tokens on half squares and snaps dragged objects, held from the press or pressed later; the GM can have tokens land on squares', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'Snap campaign');
  await expectConnected(page);
  const offGrid = (v: number, at: number, step = 70) => (((v - at) % step) + step) % step;

  await page.getByRole('button', { name: 'New NPC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Goblin');
  await page.getByRole('button', { name: 'Add to board' }).click();
  const goblin = async () => (await boardOf(page)).tokens[0];
  await expect.poll(async () => (await goblin())?.x).toBeDefined();

  const { x: cx, y: cy } = await centerOn(page, 'Goblin');
  const start = await goblin();

  // Alt+click without moving pings, and leaves the token where it is.
  await page.mouse.move(cx, cy);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(300);
  expect(await goblin()).toMatchObject({ x: start.x, y: start.y });

  // Held from the press, Alt lands the token on half squares, like walls and grid lines (it follows the pointer until
  // let go).
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(cx + 90, cy + 73, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(async () => (await goblin()).x).toBeGreaterThan(start.x);
  expect(offGrid((await goblin()).x, 0, 35)).toBe(0);
  expect(offGrid((await goblin()).y, 0, 35)).toBe(0);

  // Pressed once the drag is under way, too.
  const before = await goblin();
  const at = await centerOn(page, 'Goblin');
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 100, at.y + 60, { steps: 6 });
  await page.keyboard.down('Alt');
  await page.mouse.move(at.x + 113, at.y + 71, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(async () => (await goblin()).x).toBeGreaterThan(before.x);
  await expect.poll(async () => offGrid((await goblin()).x, 0, 35)).toBe(0);
  expect(offGrid((await goblin()).y, 0, 35)).toBe(0);

  // The map's Grid placement, in Map › Grid: dragged without Alt, the token lands in the middle of a square.
  await show(page, 'Map');
  await page.getByRole('button', { name: 'Unfold Grid' }).click();
  const placement = page.getByRole('radiogroup', { name: 'Token placement' });
  await placement.getByText('Grid', { exact: true }).click();
  await expect(placement.getByRole('radio', { name: 'Grid', exact: true })).toBeChecked();
  await show(page, 'Play');
  const placed = await goblin();
  const there = await centerOn(page, 'Goblin');
  await page.mouse.move(there.x, there.y);
  await page.mouse.down();
  await page.mouse.move(there.x + 97, there.y + 61, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await goblin()).x).toBeGreaterThan(placed.x);
  expect(offGrid((await goblin()).x, 35)).toBe(0);
  expect(offGrid((await goblin()).y, 35)).toBe(0);

  // A 2 by 1 object snaps with its edges on grid lines or halfway between them, so its center is on half squares.
  await show(page, 'Objects');
  await page.getByRole('button', { name: 'New object' }).click();
  await page
    .getByLabel('Choose object image')
    .setInputFiles({ name: 'table.png', mimeType: 'image/png', buffer: pngOf(64, 32) });
  await page.getByLabel('Width (squares)').fill('2');
  await page.getByRole('button', { name: 'Add to board' }).click();
  const table = async () => (await snapshotOf(page)).maps[0].objects[0];
  await expect.poll(async () => (await table())?.width).toBe(2);
  const atTable = await centerOn(page, 'table', 'Objects');
  await page.mouse.move(atTable.x, atTable.y);
  await page.mouse.down();
  await page.mouse.move(atTable.x + 90, atTable.y + 50, { steps: 6 });
  await page.keyboard.down('Alt');
  await page.mouse.move(atTable.x + 101, atTable.y + 63, { steps: 3 });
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
  await createGame(gm, 'Ping campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);

  // The GM works on a second map that the players can see; the player stays on the first.
  await addBlankMap(gm);
  await gm.getByLabel('Show Map 2 to players').click();
  await expect(player.getByRole('tab')).toHaveText(['Map 1', 'Map 2']);
  await expect(player.getByRole('tab', { name: 'Map 1' })).toHaveAttribute('aria-selected', 'true');

  // A drag with Alt held pings nobody; an Alt+click does: the player's tab for that map blinks.
  await dismissGettingStarted(gm);
  const gmBox = await visibleBoard(gm);
  const gmCenter = { x: gmBox.x + gmBox.width / 2, y: gmBox.y + gmBox.height / 2 };
  await gm.keyboard.down('Alt');
  await drag(gm, gmCenter, { x: gmCenter.x + 60, y: gmCenter.y + 40 });
  await player.waitForTimeout(500);
  await expect(player.locator('.tab.pinged')).toHaveCount(0);
  await gm.mouse.move(gmCenter.x, gmCenter.y);
  // Nor does an Alt press held for longer than a click, then let go.
  await gm.mouse.down();
  await gm.waitForTimeout(800);
  await gm.mouse.up();
  await player.waitForTimeout(500);
  await expect(player.locator('.tab.pinged')).toHaveCount(0);
  await gm.mouse.down();
  await gm.mouse.up();
  await gm.keyboard.up('Alt');
  await expect(player.locator('.tab.pinged')).toHaveText(/Map 2/);
  await player.getByRole('tab', { name: 'Map 2' }).click();
  await expect(player.locator('.tab.pinged')).toHaveCount(0);
  await player.getByRole('tab', { name: 'Map 1' }).click();

  // Press and hold pings too: the player holds still on Map 1 and the GM's Map 1 tab blinks.
  const playerBox = await visibleBoard(player);
  await player.mouse.move(playerBox.x + playerBox.width / 2, playerBox.y + playerBox.height / 2);
  await player.mouse.down();
  await player.waitForTimeout(800);
  await player.mouse.up();
  await expect(gm.locator('.tab.pinged')).toHaveText(/Map 1/);

  // Not with Ping on long click turned off on the settings page; Alt+click still does.
  await gm.getByRole('tab', { name: 'Map 1' }).click();
  await gm.getByRole('tab', { name: 'Map 2' }).click();
  await expect(gm.locator('.tab.pinged')).toHaveCount(0);
  await player.goto('/#/settings');
  await player.getByRole('tab', { name: 'Misc' }).click();
  await player.getByLabel('Ping on long click', { exact: true }).uncheck();
  await player.goBack();
  await expect(player.getByRole('tab', { name: 'Map 1' })).toHaveAttribute('aria-selected', 'true');
  await expect(player.locator('.canvas canvas')).toBeVisible();
  await player.waitForTimeout(500); // the board is drawn anew
  await player.mouse.move(playerBox.x + playerBox.width / 2, playerBox.y + playerBox.height / 2);
  await player.mouse.down();
  await player.waitForTimeout(800);
  await player.mouse.up();
  await gm.waitForTimeout(300);
  await expect(gm.locator('.tab.pinged')).toHaveCount(0);
  await player.keyboard.down('Alt');
  await player.mouse.down();
  await player.mouse.up();
  await player.keyboard.up('Alt');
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

test("an object's picture over the tokens turns see-through while a token is under it", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await createGame(page, 'Roof campaign');
  await expectConnected(page);
  // With fog of war the fog is drawn over the roof again, cut to its picture.
  await show(page, 'Map');
  await page.getByRole('checkbox', { name: 'Fog of war', exact: true }).check();

  // A house as large as an object may be, with only a roof, over the tokens.
  await show(page, 'Objects');
  await page.getByRole('button', { name: 'New object' }).click();
  await page.getByLabel('Name', { exact: true }).fill('House');
  await page.getByLabel('Width (squares)').fill('50');
  await page.getByLabel('Height (squares)').fill('50');
  await page.getByRole('button', { name: 'Add to board' }).click();
  await page.getByRole('button', { name: 'Select House' }).hover();
  await page.getByRole('button', { name: 'Edit House' }).click();
  await page
    .getByLabel('Choose object image over the tokens')
    .setInputFiles({ name: 'roof.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
  const house = async () => (await snapshotOf(page)).maps[0].objects[0];
  await expect.poll(async () => (await house())?.overheadImageId).toBeTruthy();
  expect((await house()).imageId).toBeNull();
  await page.locator('app-object-panel').getByRole('button', { name: 'Done' }).click();

  // It starts in the objects area, its top left corner there. Dragged by its roof (presses go through it to the
  // object beneath), a step at a time at the scale that fits the board, it comes to lie over the whole board.
  await show(page, 'Play');
  await page.getByRole('button', { name: 'Fit view' }).click();
  await page.waitForTimeout(300);
  const { worldWidth, worldHeight } = (await snapshotOf(page)).maps[0];
  const box = await visibleBoard(page);
  const scale = Math.min(box.width / worldWidth, box.height / worldHeight) * 0.95;
  const middle = { x: worldWidth / 2, y: worldHeight / 2 };
  const step = (from: number, to: number) => Math.max(-250, Math.min(250, (to - from) * scale));
  for (let i = 0; i < 8; i++) {
    const before = await house();
    if (Math.hypot(before.x - middle.x, before.y - middle.y) < 35) {
      break;
    }
    const at = await centerOn(page, 'House', 'Objects');
    await drag(page, at, {
      x: at.x + step(before.x, middle.x),
      y: at.y + step(before.y, middle.y),
    });
    await expect
      .poll(async () => {
        const after = await house();
        return after.x !== before.x || after.y !== before.y;
      })
      .toBe(true);
  }
  const placed = await house();
  expect(Math.hypot(placed.x - middle.x, placed.y - middle.y)).toBeLessThan(35);

  const center = await centerOn(page, 'House', 'Objects');
  const roof = () =>
    page.screenshot({ clip: { x: center.x - 10, y: center.y - 10, width: 20, height: 20 } });
  const covered = await roof();

  // A PC anywhere on the board is under the roof, which turns see-through so it shows.
  await show(page, 'PCs/NPCs');
  await page.getByRole('button', { name: 'New PC' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Alice');
  await page.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await snapshotOf(page)).maps[0].tokens.length).toBe(1);
  await expect.poll(async () => (await roof()).equals(covered)).toBe(false);

  // Without it the roof covers the board again.
  await page.getByRole('button', { name: 'Select Alice' }).hover();
  await page.getByRole('button', { name: 'Delete Alice' }).click();
  await expect.poll(async () => (await roof()).equals(covered)).toBe(true);
  expect(errors).toEqual([]);
});

test("a click on a sheet's skill rolls the campaign's test, named for the PC, for everybody, as hard as chosen", async ({
  browser,
}) => {
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gm = await gmContext.newPage();
  const player = await playerContext.newPage();

  await gm.goto('/');
  await createGame(gm, 'Sheet roll campaign');
  await expectConnected(gm);

  // The GM picks the tests of Drakar och Demoner Expert on the Campaign page.
  await gm.goto('/#/campaign');
  const tests = gm.locator('details', { has: gm.getByRole('heading', { name: 'Tests' }) });
  await tests.locator('summary').click();
  await tests.getByLabel('Preset').selectOption('dod1985');
  await expect(tests.getByLabel('Skill roll')).toHaveValue('1T20');
  const save = tests.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(save).toBeDisabled();
  await gm.goto('/#/board');
  await expectConnected(gm);

  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await show(gm, 'People');
  await expect(personListed(gm, 'Alice')).toBeVisible();
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'New PC' }).click();
  await gm.getByLabel('Name', { exact: true }).fill('Hero');
  await gm.getByRole('button', { name: 'Add to board' }).click();
  await expect.poll(async () => (await boardOf(player)).tokens.length).toBe(1);
  // The form closed, so the GM's Dice section shows its log again.
  await gm.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Alice gives her PC a sheet from a file, and clicks its skill.
  await selectOnBoard(player, 'Hero', 'Hero (PC): double-click to edit');
  await show(player, 'Sheet');
  const sheet = player.locator('app-character-sheet-panel');
  const chooser = player.waitForEvent('filechooser');
  await sheet.getByRole('button', { name: 'Upload' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'hero.yaml',
    mimeType: 'application/yaml',
    buffer: Buffer.from('skills:\n  Lyssna: 13\n'),
  });
  const skill = sheet.getByRole('button', { name: 'Lyssna', exact: true });
  await expect(skill).toHaveAttribute('title', 'Roll Lyssna (13); right-click to choose how hard');
  await skill.click();

  // Both see the roll, named for the PC, with what was rolled and how it went.
  const lastRoll = (page: Page) =>
    page.getByRole('list', { name: 'Rolls' }).getByRole('listitem').last();
  for (const page of [player, gm]) {
    const roll = lastRoll(page);
    await expect(roll.locator('.name')).toHaveText('Hero');
    await expect(roll.locator('.label')).toHaveText('Lyssna 13:');
    await expect(roll.locator('.notation')).toHaveText('1T20');
    await expect(roll.locator('.total')).toHaveText(/Perfekt|Fummel|Success|Failure/);
  }

  // A right-click opens the ring of difficulties: Alice goes round to Svår and rolls it, past the time the server
  // leaves between one participant's rolls (a quarter of a second).
  await player.waitForTimeout(300);
  await skill.click({ button: 'right' });
  const ring = player.getByRole('menu', { name: 'How hard to roll Lyssna' });
  await expect(ring.getByRole('menuitem', { name: 'Roll Lyssna, Normal' })).toBeFocused();
  await player.keyboard.press('ArrowRight');
  await player.keyboard.press('ArrowRight');
  await expect(ring.getByRole('menuitem', { name: 'Roll Lyssna, Svår' })).toBeFocused();
  await player.keyboard.press('Enter');
  await expect(ring).toBeHidden();
  for (const page of [player, gm]) {
    await expect(lastRoll(page).locator('.label')).toHaveText('Lyssna 13, Svår:');
  }
});

test('the GM gives the players a handout: revealed it waits in their Handouts, opened it pops up on their screens', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  const player = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'Handout campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await show(gm, 'People');
  await expect(personListed(gm, 'Alice')).toBeVisible();

  // The GM writes a letter with a picture, and reveals it quietly.
  await show(gm, 'Handouts');
  await gm.getByRole('button', { name: 'Add handout' }).click();
  const editor = gm.locator('app-handout-window');
  await editor.getByLabel('Title (players see it)').fill('Letter from the duke');
  await editor
    .getByLabel('Choose handout picture')
    .setInputFiles({ name: 'letter.png', mimeType: 'image/png', buffer: pngOf(400, 300) });
  // Uploaded, the picture is the handout's: only then do the players get it with the rest.
  await expect(editor.locator('.preview-picture')).toBeVisible();
  await editor.getByLabel('Text for players').fill('Meet me at **midnight**');
  await editor.getByLabel('Only for you (GM)').fill('Forged by the duke');
  await editor.getByLabel('Revealed to players').check();

  await show(player, 'Handouts');
  const row = player.locator('.handout-list li').filter({ hasText: 'Letter from the duke' });
  await expect(row).toHaveClass(/unread/);
  await expect(player.getByRole('button', { name: 'Handouts section' })).toHaveAttribute(
    'title',
    'Handouts (1 new)',
  );
  const reader = player.locator('app-handout-window');
  await expect(reader).toHaveCount(0);

  // Opened for the players, it pops up on Alice's screen, picture and all, and is read; the GM's text stays the GM's.
  await editor.getByRole('button', { name: 'Open for players' }).click();
  await expect(
    gm.locator('app-notice-card').filter({ hasText: 'opened for 1 player' }),
  ).toBeVisible();
  await expect(reader).toContainText('midnight');
  await expect(reader.locator('.picture img')).toBeVisible();
  await expect(reader).not.toContainText('Forged');
  await expect(row).not.toHaveClass(/unread/);

  // The picture whole, closed with Esc; the window closed, the letter is read again from the list.
  await reader.getByRole('button', { name: 'Show the picture whole' }).click();
  const whole = player.getByRole('button', { name: 'Close the picture of Letter from the duke' });
  await expect(whole).toBeVisible();
  await player.keyboard.press('Escape');
  await expect(whole).toHaveCount(0);
  await reader.getByRole('button', { name: 'Close handout' }).click();
  await expect(reader).toHaveCount(0);
  await row.click();
  await expect(reader).toContainText('midnight');

  // Deleted, it is gone from Alice's screen and list; the GM's Undo brings it back.
  await editor.getByRole('button', { name: 'Delete handout' }).click();
  await expect(reader).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await gm
    .locator('app-notice-card')
    .filter({ hasText: 'Letter from the duke deleted' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(row).toBeVisible();
});

test('the GM puts a clock on the board: players see it fill, fill it once allowed, and hear when it is full', async ({
  browser,
}) => {
  const gm = await (await browser.newContext()).newPage();
  const player = await (await browser.newContext()).newPage();
  await gm.goto('/');
  await createGame(gm, 'Clock campaign');
  await expectConnected(gm);
  const joinCode = await joinCodeOf(gm);
  await player.goto(`/#/join/${joinCode}`);
  await joinAs(player, 'Alice');
  await expectConnected(player);
  await expect(player.getByRole('button', { name: 'Clocks section' })).toHaveCount(0);

  // The GM makes a danger of four segments, shown to the players, and puts it on the board.
  await show(gm, 'Clocks');
  const list = gm.locator('app-clock-list');
  await list.getByRole('button', { name: 'Clock' }).click();
  await list.getByLabel('Name').fill('Guards alerted');
  await list.getByRole('button', { name: '4', exact: true }).click();
  await list.getByLabel('Show to players').check();
  await list.getByRole('button', { name: 'Add' }).click();
  await list.getByRole('button', { name: 'Put on the board: Guards alerted' }).click();

  const onBoard = player.locator('app-clock-strip .clock');
  await expect(onBoard).toHaveAttribute('title', 'Danger · Guards alerted 0/4');
  await expect(player.getByRole('button', { name: 'Clocks section' })).toBeVisible();

  // Three segments from the pie: Alice sees it, and the GM can take it back.
  await list.locator('app-clock-pie path').nth(2).click();
  await expect(onBoard).toHaveAttribute('title', 'Danger · Guards alerted 3/4');
  await gm
    .locator('app-notice-card')
    .filter({ hasText: 'Guards alerted 0/4 → 3/4' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(onBoard).toHaveAttribute('title', 'Danger · Guards alerted 0/4');

  // Players can fill it: Alice fills it from the board, and everybody hears it is full.
  await list.locator('app-clock-pie path').nth(2).click();
  await list.locator('li').filter({ hasText: 'Guards alerted' }).hover();
  await list.getByRole('button', { name: 'Change Guards alerted' }).click();
  await list.getByLabel('Players can fill it').check();
  await list.getByRole('button', { name: 'Save' }).click();
  await player.locator('app-clock-strip li').hover();
  await player.getByRole('button', { name: 'Fill a segment of Guards alerted' }).click();
  await expect(
    player.locator('app-notice-card').filter({ hasText: 'Clock full: Guards alerted' }),
  ).toBeVisible();
  await expect(
    gm.locator('app-notice-card').filter({ hasText: 'Clock full: Guards alerted' }),
  ).toBeVisible();

  // Hidden again, it is gone from Alice's board.
  await list.getByRole('button', { name: 'Hide Guards alerted' }).click();
  await expect(player.locator('app-clock-strip li')).toHaveCount(0);
});

test('the GM imports a DD2VTT file with the + after the map tabs, as a new hidden map named after it', async ({
  page,
}) => {
  await page.goto('/');
  await createGame(page, 'E2E import');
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
  await gm.keyboard.press('Escape');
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
