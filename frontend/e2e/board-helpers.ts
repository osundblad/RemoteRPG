import { deflateSync } from 'node:zlib';
import { expect, Page } from '@playwright/test';

/** A plain PNG of the given size, made on the spot so the tests need no fixture files. */
export function pngOf(width: number, height: number) {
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
export async function snapshotOf(page: Page) {
  const me = await (await page.request.get('/api/me')).json();
  return (await page.request.get(`/api/sessions/${me.sessionId}/board`)).json();
}

/** Adds a blank map with the + after the map tabs, which opens with it. */
export async function addBlankMap(gm: Page) {
  await gm.getByRole('button', { name: 'Add map' }).click();
  await gm.getByRole('menuitem', { name: 'Blank map' }).click();
}

/** Opens what players may do (the pictures after People in the top bar) and gives its box, for the GM to change. */
export async function playerRules(page: Page) {
  const pill = page.getByRole('button', { name: 'What players may do' });
  if ((await pill.getAttribute('aria-expanded')) !== 'true') {
    await pill.click();
  }
  return page.getByRole('dialog', { name: 'What players may do' });
}

/**
 * Closes what players may do, and waits until it is gone: the button still says it is open until the page is drawn
 * again, and {@link playerRules} would take it for open.
 */
export async function closePlayerRules(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'What players may do' })).toHaveCount(0);
}

/** The GM picks which PCs players move: No PCs (their moves paused), Own PCs or All PCs. */
export async function pcMoves(gm: Page, moves: 'No PCs' | 'Own PCs' | 'All PCs') {
  await (await playerRules(gm)).getByRole('radio', { name: moves }).check({ force: true });
}

/**
 * The person's entry in the People box: only there, as the Getting started card names players without a PC in a list
 * item of its own.
 */
export function personListed(page: Page, name: string) {
  return page
    .getByRole('dialog', { name: 'People' })
    .getByRole('listitem')
    .filter({ hasText: name });
}

/**
 * Shows a section of the tools on the left or the side panel on the right, unless it is shown already. "People" is
 * the box the People button in the header opens; it is closed again before any other section is shown.
 */
export async function show(page: Page, section: string) {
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
export async function boardOf(page: Page) {
  const snapshot = await snapshotOf(page);
  const { tokens, strokes, walls, fog } = snapshot.maps[0];
  return { ...snapshot, tokens, strokes, walls, fog };
}

/**
 * The part of the board's canvas that the panels, lying over its sides, leave in sight: what the view is fitted and
 * centered in (see view-maths.ts, visibleArea), and where clicks reach the board.
 */
export async function visibleBoard(page: Page) {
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
export async function centerOn(page: Page, label: string, section = 'PCs/NPCs') {
  // The GM's "Getting started" card lies over the middle of an empty board.
  const gettingStarted = page.getByRole('button', { name: "Got it, don't show this again" });
  if (await gettingStarted.isVisible()) {
    await gettingStarted.click();
  }
  await show(page, section);
  // Selected first: that closes a form open for a new token, and the list may move up as the panel gets shorter.
  const row = page.getByRole('button', { name: `Select ${label}`, exact: true });
  await row.click();
  await page.waitForTimeout(300);
  // At a person's pace: the first click may open the token's sheet, and the board is centered in the room that leaves.
  await row.dblclick({ delay: 150 });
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
export async function selectOnBoard(page: Page, label: string, legend: string) {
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
export async function viewAround(page: Page, label: string) {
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
export async function expectConnected(page: Page) {
  await expect(page.getByRole('status', { name: 'Connected' })).toBeVisible({
    timeout: BOARD_LOAD_TIMEOUT,
  });
}

/** Drags with the mouse from one point on the screen to another. */
export async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

/** Puts away the GM's "Getting started" card, which covers part of an empty board. */
export async function dismissGettingStarted(gm: Page) {
  await gm.getByRole('button', { name: "Got it, don't show this again" }).click();
}

/**
 * Creates a game on the home page, its GM named Gwen: from the Game Master tools, opened first. It starts with every
 * tool on the board, ticked under Tools on the board in the create form (kept in this guest's browser). Its name starts
 * with E2E, which tells it from people's own campaigns when the tests' are deleted.
 */
export async function createGame(page: Page, name: string) {
  const tools = page.locator('details.gm-tools');
  if (!(await tools.evaluate((d) => (d as HTMLDetailsElement).open))) {
    await tools.locator(':scope > summary').click();
  }
  const form = page.locator('form.create');
  const startTools = form.locator('app-new-campaign-tools');
  await startTools.locator('summary').click(); // the fold opens: its checkboxes are hidden while it is folded
  await startTools.getByRole('checkbox', { name: 'All tools' }).check();
  await expect(startTools.locator('summary')).toContainText('Draw, Walls, Floors');
  await form.getByLabel('Campaign name').fill(`E2E ${name}`);
  await form.getByLabel('Your name').fill('Gwen');
  await form.getByRole('button', { name: /Create campaign/ }).click();
}

/** Joins the game of the code in the join card (filled in by an invite link) as a player of that name. */
export async function joinAs(page: Page, name: string) {
  const form = page.locator('form.join');
  await form.getByLabel('Your name').fill(name);
  await form.getByRole('button', { name: /Join game/ }).click();
}

/** The campaign's join code, from the invite in the GM's People box (opened and closed again). */
export async function joinCodeOf(gm: Page): Promise<string> {
  await gm.getByRole('button', { name: 'People', exact: true }).click();
  const code = (
    await gm.getByRole('region', { name: 'Invite players' }).locator('code').innerText()
  ).trim();
  await gm.getByRole('button', { name: 'People', exact: true }).click();
  return code;
}
