// The tutorial campaign's generator (see README.md), run by generate.sh with the app at the address given:
//   node generate.mjs <address> pictures [name...]   takes the help's pictures (all, or those named)
//   node generate.mjs <address> serve [campaign]      opens the campaign to change in the app, then saves it here
//   node generate.mjs - tidy <folder> [campaign]      saves a campaign (a download unzipped, or edited) here, tidied
// The campaign is maps (the guides' map campaign, maps/), practice (the guides' practice game, practice/), travel
// (the travel maps', travel/), or The Sunken Keep when none is named.
// Run from frontend/, whose packages have Playwright.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIRST_GAME_PICTURES,
  firstGamePictures,
  PEOPLE_PICTURE,
  peoplePicture,
  PRACTICE_PICTURES,
  practicePictures,
} from './practice.mjs';
import { TRAVEL_PICTURES, travelPictures } from './travel.mjs';
import { campaignJsonIn, pictureIn, renamedFileOf } from './files.mjs';
import { writeSizes } from '../../../../frontend/scripts/help-picture-sizes.mjs';

const { chromium, request } = createRequire(`${process.cwd()}/package.json`)('playwright');

const here = dirname(fileURLToPath(import.meta.url));
/**
 * The campaigns, each as a campaign download unzipped (campaign.json and images/): The Sunken Keep, which the Start
 * here pictures come from, and Guide maps, a map for each step-by-step guide on what the board does whatever the game
 * system (walls, floors, hatching...), so a guide's pictures can be taken again from its own map. Kept apart so the
 * Start here pictures show no tabs of those maps. Practice game is the small game the other guides build, step by
 * step: a crypt, an inn, a village and a dark cellar, with the same few PCs and NPCs.
 */
const CAMPAIGNS = {
  keep: join(here, 'campaign'),
  maps: join(here, 'maps'),
  practice: join(here, 'practice'),
  travel: join(here, 'travel'),
};
/** The campaign folder a command names (maps, practice, travel), The Sunken Keep's when it names none. */
const campaignDirOf = (name) => {
  const dir = CAMPAIGNS[name ?? 'keep'];
  if (!dir) throw new Error(`Unknown campaign ${name}: ${Object.keys(CAMPAIGNS).join(', ')}`);
  return dir;
};
const helpDir = join(here, '../../../../frontend/public/help');
const work = join(here, '../../../../target/tutorial');
const [base, command = 'pictures', ...names] = process.argv.slice(2);

/** The campaign's name, also when it is made anew. */
const CAMPAIGN = 'The Sunken Keep';
/** The GM, and the player who plays Lina. */
const GM = 'Gwen';
const PLAYER = 'Alice';
/** The GM's way in, as the app's rejoin links are: the code, their key, and their name for the form. */
const gmLink = (campaign) =>
  `/#/join/${campaign.joinCode}?key=${encodeURIComponent(campaign.rejoinKey)}` +
  `&name=${encodeURIComponent(campaign.displayName)}`;
/** Pictures are taken at twice the screen's size, and shown at half of it by the help. */
const SHOT = { type: 'jpeg', quality: 85 };
/** How wide the step-by-step guides show a slim picture beside its step, in pixels (22rem, see page-styles.ts). */
const SLIM_WIDTH = 352;

// ---------------------------------------------------------------------------------------------------------------
// The campaign on the server

/** The campaign folder as a campaign download (a zip), to import. */
function campaignZip(campaignDir) {
  const zip = join(mkdtempSync(join(tmpdir(), 'tutorial-')), 'campaign.zip');
  execFileSync('zip', ['-qr', zip, '.'], { cwd: campaignDir });
  return readFileSync(zip);
}

/** The CSRF token the API asks for with every change, from the cookie a first request gets. */
async function csrf(api) {
  await api.get('/api/auth/status');
  const cookie = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN');
  return { 'X-XSRF-TOKEN': cookie.value };
}

/**
 * Puts the campaign on the server, as a new campaign of the caller's (imported, or made anew while there is none
 * here yet), and returns what the server says of it: its id, its invitation code and its GM's rejoin key.
 */
async function putCampaign(api, campaignDir = CAMPAIGNS.keep) {
  const headers = await csrf(api);
  if (!existsSync(join(campaignDir, 'campaign.json'))) {
    const made = await api.post('/api/sessions', { headers, data: { sessionName: CAMPAIGN, displayName: GM } });
    return ok(made, 'making the campaign');
  }
  const imported = await api.post('/api/admin/sessions/import', {
    headers,
    multipart: { file: { name: 'campaign.zip', mimeType: 'application/zip', buffer: campaignZip(campaignDir) } },
  });
  return ok(imported, 'importing the campaign');
}

async function ok(response, what) {
  if (!response.ok()) {
    throw new Error(`${what}: ${response.status()} ${await response.text()}`);
  }
  return response.json();
}

/** Saves the campaign on the server over the campaign folder, as its download unzipped. */
async function saveCampaign(api, sessionId, campaignDir) {
  const download = await api.get(`/api/admin/sessions/${sessionId}/export`);
  if (!download.ok()) {
    throw new Error(`downloading the campaign: ${download.status()}`);
  }
  const temp = mkdtempSync(join(tmpdir(), 'tutorial-'));
  const zip = join(temp, 'campaign.zip');
  writeFileSync(zip, await download.body());
  execFileSync('unzip', ['-q', zip, '-d', join(temp, 'campaign')]);
  tidy(join(temp, 'campaign'), campaignDir);
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/**
 * Saves the campaign in the folder (a download unzipped, or the campaign edited by hand) over the campaign here, made
 * to differ from it only where it changed, so its diff can be read: an import and a download give the campaign, its
 * maps, their parts and its pictures new ids, and new dates. What is the same keeps its id (pictures by their bytes,
 * maps by their place, a map's PCs/NPCs by type and name, its other parts by what they are), every reference with it,
 * and the campaign keeps its dates; the JSON is laid out the same way every time.
 */
function tidy(folder, campaignDir) {
  const fresh = JSON.parse(readFileSync(campaignJsonIn(folder), 'utf8'));
  const oldFile = join(campaignDir, 'campaign.json');
  const old = existsSync(oldFile) ? JSON.parse(readFileSync(oldFile, 'utf8')) : null;
  /** The fresh ids of things that were here before, and the ids they had. */
  const ids = new Map();
  if (old) {
    const bytes = (dir, image) =>
      createHash('sha256').update(readFileSync(pictureIn(dir, image))).digest('hex');
    const before = new Map(old.images.map((image) => [bytes(campaignDir, image), image.id]));
    for (const image of fresh.images) {
      const id = before.get(bytes(folder, image));
      if (id) ids.set(image.id, id);
    }
    fresh.maps.forEach((map, n) => {
      const was = old.maps[n];
      if (!was) return;
      ids.set(map.id, was.id);
      for (const [list, parts] of Object.entries(map)) {
        if (Array.isArray(parts) && Array.isArray(was[list])) {
          matchParts(parts, was[list], ids);
        }
      }
    });
    fresh.exportedAt = old.exportedAt;
    fresh.createdAt = old.createdAt;
  }
  // Every file named is checked, where it is read from and where it goes, before anything is removed or written
  const copies = fresh.images.map((image) => [pictureIn(folder, image), renamedFileOf(image, ids)]);
  const json = JSON.stringify(fresh, null, 2).replace(UUID, (id) => ids.get(id) ?? id) + '\n';
  rmSync(campaignDir, { recursive: true, force: true });
  mkdirSync(join(campaignDir, 'images'), { recursive: true });
  writeFileSync(join(campaignDir, 'campaign.json'), json);
  for (const [from, to] of copies) {
    copyFileSync(from, join(campaignDir, to));
  }
}

/** Gives the parts of a map (with ids) that were there before their old ids: PCs/NPCs by type and name, the rest by what they are. */
function matchParts(parts, was, ids) {
  const key = (part) =>
    part.type && part.label !== undefined
      ? `${part.type} ${part.label}`
      : JSON.stringify({ ...part, id: undefined, createdAt: undefined, characterId: undefined }).replace(
          UUID,
          (id) => ids.get(id) ?? id,
        );
  const unused = was.filter((part) => part && typeof part === 'object' && part.id);
  for (const part of parts) {
    if (!part || typeof part !== 'object' || !part.id) continue;
    const i = unused.findIndex((w) => key(w) === key(part));
    if (i >= 0) {
      ids.set(part.id, unused[i].id);
      unused.splice(i, 1);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Pages

const context = (browser) =>
  browser.newContext({ baseURL: base, viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });

async function connected(page) {
  await page.getByRole('status', { name: 'Connected' }).waitFor({ timeout: 30_000 });
}

/**
 * Shows the section of the board's side panels, or hides it, unless it is so already. Waits until its icon says so:
 * asked again before that, it would be clicked back.
 */
async function show(page, section, shown = true) {
  const icon = (pressed) => page.getByRole('button', { name: `${section} section`, exact: true, pressed });
  if (await icon(!shown).count()) {
    await icon(!shown).click();
  }
  await icon(shown).waitFor();
}

/** Puts the Getting started card away for good, as the guides' readers have long since: it would cover the board. */
async function putCardAway(page) {
  const card = page.getByRole('region', { name: 'Getting started' });
  await card.getByRole('button', { name: "Got it, don't show this again" }).click();
  await card.waitFor({ state: 'detached' });
}

/** Unfolds a part of the Map section, unless it is open; gives the part. */
async function unfold(page, part) {
  await show(page, 'Map');
  const group = page.getByRole('group', { name: part, exact: true });
  const folded = group.locator('button.fold[aria-expanded="false"]');
  await group.waitFor();
  if (await folded.count()) {
    await folded.click();
  }
  return group;
}

/** Puts the campaign on the server as the page's own, and opens it there as its GM, by the name if one is given. */
async function enter(page, campaignDir, name) {
  const campaign = await putCampaign(page.context().request, campaignDir);
  await page.goto(gmLink({ ...campaign, displayName: name ?? campaign.displayName }));
  await page.getByRole('button', { name: /Rejoin as Game Master|Join game/ }).click();
  await connected(page);
  return campaign;
}

/** Joins the campaign from the front page with its invitation code: with the name, or signed in, under their own. */
async function joinGame(page, campaign, name) {
  // Typed once the front page has settled: typed while it starts, the fields come out empty.
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const joinForm = page.locator('form.join');
  await joinForm.getByLabel('Invitation code').fill(campaign.joinCode);
  if (name) {
    await joinForm.getByLabel('Your name').fill(name);
  }
  await joinForm.getByRole('button', { name: /Join game/ }).click();
  await connected(page);
}

/**
 * Widens the side panel until the part of it is as wide as the guides show a slim picture: from its narrowest, a step
 * of its handle at a time. Each step waits for the handle's width, drawn with the panel's, before the part is measured
 * again. Gives the handle: a double click on it gives the panel its usual width back.
 */
async function widenPanel(page, part) {
  const resizer = page.getByRole('separator', { name: 'Resize the side panel' });
  const handle = await resizer.elementHandle();
  await resizer.focus();
  await page.keyboard.press('Home');
  await page.waitForFunction((el) => el.ariaValueNow === el.ariaValueMin, handle);
  while ((await part.boundingBox()).width < SLIM_WIDTH) {
    const before = Number(await resizer.getAttribute('aria-valuenow'));
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(([el, was]) => Number(el.ariaValueNow) > was, [handle, before]);
  }
  return resizer;
}

/** Puts away what typing and pointing leave on a picture: the focus ring, hover cards. */
async function settle(page) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
}

/** The pictures asked for: all when none are named. */
const wanted = (name) => names.length === 0 || names.includes(name);

async function picture(name, take) {
  if (wanted(name)) {
    await take(join(helpDir, `${name}.jpg`));
    console.log(`help/${name}.jpg`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The help's pictures

async function pictures() {
  const browser = await chromium.launch();
  try {
    await takePictures(browser);
  } catch (error) {
    // What each page showed when it went wrong, to see why.
    const pages = browser.contexts().flatMap((c) => c.pages());
    for (const [i, page] of pages.entries()) {
      await page.screenshot({ path: join(work, `failed-${i + 1}.png`) }).catch(() => {});
    }
    console.error(`Failed; the pages as they were are in target/tutorial/failed-*.png`);
    throw error;
  } finally {
    await browser.close();
  }
}

async function takePictures(browser) {
  // The practice game's GM is Gwen too, unless they have signed in.
  const enterPractice = (name) => (page) => enter(page, CAMPAIGNS.practice, name);
  const tools = { browser, context, join: joinGame, putCardAway, show, unfold, settle, frameBoard, widenPanel, wanted, picture };
  if (names.includes(PEOPLE_PICTURE)) {
    await peoplePicture({ ...tools, enter: enterPractice() });
    return;
  }
  if (PRACTICE_PICTURES.some(wanted)) {
    await practicePictures({ ...tools, enter: enterPractice(GM) });
  }
  if (FIRST_GAME_PICTURES.some(wanted)) {
    await firstGamePictures({ ...tools, enter: enterPractice(GM) });
  }
  if (TRAVEL_PICTURES.some(wanted)) {
    await travelPictures({ ...tools, enter: (page) => enter(page, CAMPAIGNS.travel, GM) });
  }
  // Only those with campaigns of their own: no need for the others.
  const takenAbove = [...PRACTICE_PICTURES, ...FIRST_GAME_PICTURES, ...TRAVEL_PICTURES];
  if (names.length === 0 || names.some((name) => !takenAbove.includes(name))) {
    // The GM makes a game of their own first, as a newcomer does: the pictures of making one, and the name the
    // tutorial campaign's GM gets when they import it (the name they have in the game they are in).
    let gm = await (await context(browser)).newPage();
    await gm.goto('/');
    const tools = gm.locator('details.gm-tools');
    if (!(await tools.evaluate((d) => d.open))) {
      await tools.locator(':scope > summary').click();
    }
    const create = gm.locator('form.create');
    await create.getByLabel('Campaign name').fill(CAMPAIGN);
    await create.getByLabel('Your name').fill(GM);
    await settle(gm);
    await picture('gm-tools', (path) => tools.screenshot({ path, ...SHOT }));
    await create.getByRole('button', { name: /Create game/ }).click();
    await connected(gm);

    const card = gm.getByRole('region', { name: 'Getting started' });
    await card.waitFor();
    await gm.waitForTimeout(1200);
    await picture('getting-started', async (path) => {
      const box = await card.boundingBox();
      const pad = 28;
      const clip = { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad };
      await gm.screenshot({ path, clip, ...SHOT });
    });

    // The tutorial campaign, the GM's, in a tab of its own: a tab stays in the game it is in.
    const tutorial = await putCampaign(gm.context().request);
    gm = await gm.context().newPage();
    await gm.goto(gmLink(tutorial));
    await gm.getByRole('button', { name: /Rejoin as Game Master|Join game/ }).click();
    await connected(gm);

    // A player types the code on the front page, and joins.
    const player = await (await context(browser)).newPage();
    await player.goto('/');
    const joinForm = player.locator('form.join');
    await joinForm.getByLabel('Invitation code').fill(tutorial.joinCode);
    await joinForm.getByLabel('Your name').fill(PLAYER);
    await settle(player);
    await picture('join-a-game', (path) => joinForm.screenshot({ path, ...SHOT }));
    await joinForm.getByRole('button', { name: /Join game/ }).click();
    await connected(player);

    // The form for another PC, the player's: shown, not added. Before anything is selected: selecting a token
    // closes the form.
    await show(gm, 'PCs/NPCs');
    await gm.getByRole('button', { name: 'New PC' }).click();
    const form = gm.locator('app-add-token-panel');
    await form.getByLabel('Name', { exact: true }).fill('Nina');
    await form.getByLabel('Controlled by').selectOption({ label: PLAYER });
    // As wide as the guides show it beside its step, so it is sharp there.
    const resizer = await widenPanel(gm, form);
    await settle(gm);
    await picture('pc-controlled-by', (path) => form.screenshot({ path, ...SHOT }));
    await resizer.dblclick();
    await form.getByRole('button', { name: 'Cancel' }).click();

    // The GM gives Lina to the player: selects him in PCs/NPCs and picks who controls him.
    await show(gm, 'PCs/NPCs');
    await gm.getByRole('button', { name: 'Select Lina', exact: true }).click();
    await gm.locator('app-selected-token-panel').getByRole('button', { name: 'Edit Lina' }).click();
    await gm.getByLabel('Controlled by').selectOption({ label: PLAYER });
    await player.getByText('You have no PC on this map yet').waitFor({ state: 'detached' });

    const people = gm.getByRole('button', { name: 'People', exact: true });
    await people.click();
    const box = gm.locator('.people-box');
    await box.getByText(PLAYER).first().waitFor();
    await settle(gm);
    await picture('invite', (path) => box.screenshot({ path, ...SHOT }));
    await people.click();

    // The player's board: their PC selected in its room, its row in PCs/NPCs, a roll in Dice.
    await show(player, 'PCs/NPCs');
    await player.getByRole('button', { name: 'Select Lina', exact: true }).dblclick({ delay: 150 });
    await player.waitForTimeout(800);
    await show(player, 'Sheet', false); // an empty sheet says nothing here
    // The whole board again: the double click brought Lina to the middle.
    await player.getByRole('button', { name: 'Fit view' }).click();
    const roller = player.locator('form.roller');
    await roller.locator('input.notation-field').fill('d20');
    await roller.getByRole('button', { name: 'Roll', exact: true }).click();
    await player.locator('app-dice-panel li').filter({ hasText: 'd20' }).first().waitFor();
    await player.waitForTimeout(1500);
    await settle(player);
    await player.mouse.move(700, 880);
    await picture('player-board', (path) => player.screenshot({ path, ...SHOT }));

    await dysonPictures(browser, gm.context());
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The Dyson hatching guide's pictures

/** The Dyson hatching map's board (maps/campaign.json): the rooms, a square of margin round them for the hatching. */
const DYSON_BOARD = { x: 1120, y: 420, width: 630, height: 700 };
/** The secret door, in the middle: it leads from the big room west into a small one. */
const DYSON_SECRET_DOOR = { x: 1295, y: 665 };

/**
 * The part of the board's canvas that the side panels, lying over its sides, leave in sight: what Fit view fits the
 * board in, and where clicks reach the board (as e2e/board-helpers.ts finds it).
 */
async function visibleBoard(page) {
  const box = await page.locator('.canvas canvas').boundingBox();
  const cover = await page.locator('.body').evaluate((body) => {
    const style = getComputedStyle(body);
    const px = (name) => parseFloat(style.getPropertyValue(name)) || 0;
    return { left: px('--cover-left'), right: px('--cover-right') };
  });
  const width = box.width - cover.left - cover.right;
  return width < 120 ? box : { x: box.x + cover.left, y: box.y, width, height: box.height };
}

/**
 * Fits the board (its corner and size, in its own pixels) in the part of the canvas in sight (Fit view: centered, at
 * 95% of what fits, see view-maths.ts fittedView), with Move in hand, and gives the function from a point on the board
 * to where it is on the screen. Done anew for each picture, as the panels and the player view change the view.
 */
async function frameBoard(page, board) {
  await show(page, 'Play');
  // Move in hand: with another tool (a wall's, left by the Walls section) a click would draw rather than open a door.
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await page.getByRole('button', { name: 'Fit view' }).click();
  // Hatching is drawn a part at a time after a change of view.
  await page.waitForTimeout(1500);
  const area = await visibleBoard(page);
  const scale = Math.min(area.width / board.width, area.height / board.height) * 0.95;
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  return (p) => ({
    x: middle.x + (p.x - board.x - board.width / 2) * scale,
    y: middle.y + (p.y - board.y - board.height / 2) * scale,
  });
}

/** The rooms of the Dyson hatching map, framed, as a picture. */
async function roomsPicture(page, name) {
  if (!wanted(name)) return;
  const at = await frameBoard(page, DYSON_BOARD);
  await settle(page);
  const from = at(DYSON_BOARD);
  const to = at({ x: DYSON_BOARD.x + DYSON_BOARD.width, y: DYSON_BOARD.y + DYSON_BOARD.height });
  await picture(name, (path) =>
    page.screenshot({ path, clip: { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y }, ...SHOT }),
  );
}

const DYSON_PICTURES = ['dyson-plain', 'dyson-setup', 'dyson-gm', 'dyson-player-hidden', 'dyson-player-found'];

/** Ticks or unticks the map's Dyson hatching and its fog of war, in the Map section. */
async function hatchingAndFog(page, on) {
  const hatching = await unfold(page, 'Dyson hatching');
  for (const box of [hatching.locator('input[name=hatching]'), page.getByRole('checkbox', { name: 'Fog of war' })]) {
    await box.setChecked(on);
  }
  await page.waitForTimeout(800);
}

/**
 * The Dyson hatching guide's pictures, from its map in Guide maps (maps/), as its GM: the rooms as walls, doors
 * and floors alone, what the hatching needs (thin walls, floors, the option), the GM's board, and the board as the
 * players see it before and after they find the secret door: a player's own (Alice's, with the PC), as the GM's
 * Player view adds its Preview PC, whose sight shows more.
 */
async function dysonPictures(browser, gmContext) {
  if (!DYSON_PICTURES.some(wanted)) return;
  const gm = await gmContext.newPage();
  const maps = await enter(gm, CAMPAIGNS.maps);
  await putCardAway(gm);
  await gm.getByRole('tab', { name: /Dyson hatching/ }).click();
  await gm.waitForTimeout(800);
  // The map comes without fog (its board was fitted to the rooms): what the PC sees, worked out anew with Update FoW,
  // which is there while Auto update is off.
  const auto = gm.getByRole('checkbox', { name: 'Auto Update FoW' });
  await show(gm, 'Map');
  await auto.setChecked(false);
  await show(gm, 'Play');
  await gm.getByRole('button', { name: 'Update FoW' }).click();
  await gm.waitForTimeout(800);
  await show(gm, 'Map');
  await auto.setChecked(true);

  // The rooms alone: walls, doors and floors, without the hatching or the fog.
  if (wanted('dyson-plain')) {
    await hatchingAndFog(gm, false);
    await show(gm, 'PCs/NPCs');
    await roomsPicture(gm, 'dyson-plain');
    await hatchingAndFog(gm, true);
  }

  // What it needs: the walls' tools with Thin picked, the floored rooms, and the option ticked under Map.
  if (wanted('dyson-setup')) {
    await show(gm, 'PCs/NPCs');
    await frameBoard(gm, DYSON_BOARD);
    // Thin picked under the wall tools, as the hatching needs.
    await show(gm, 'Walls');
    await (await unfold(gm, 'Dyson hatching')).scrollIntoViewIfNeeded();
    await settle(gm);
    await picture('dyson-setup', (path) => gm.screenshot({ path, ...SHOT }));
  }

  // The GM's board: the secret door marked, the small room behind it floored and hatched round.
  await show(gm, 'PCs/NPCs');
  await roomsPicture(gm, 'dyson-gm');

  if (!wanted('dyson-player-hidden') && !wanted('dyson-player-found')) return;
  // A player joins with the invitation code, and the GM gives them Aron.
  const player = await (await context(browser)).newPage();
  await joinGame(player, maps, PLAYER);
  await show(gm, 'PCs/NPCs');
  await gm.getByRole('button', { name: 'Select Aron', exact: true }).click();
  await gm.locator('app-selected-token-panel').getByRole('button', { name: 'Edit Aron' }).click();
  await gm.getByLabel('Controlled by').selectOption({ label: PLAYER });
  await player.getByText('You have no PC on this map yet').waitFor({ state: 'detached' });

  // The player's board: the secret door a plain wall, the small room rock, the hatching running on along the wall.
  await roomsPicture(player, 'dyson-player-hidden');

  // The GM reveals the secret door (a click with Move) and opens it (another): the PC sees into the room.
  if (wanted('dyson-player-found')) {
    const at = await frameBoard(gm, DYSON_BOARD);
    const door = at(DYSON_SECRET_DOOR);
    // Each click waits for the server's answer: one too soon after the reveal reveals it again rather than open it.
    await gm.mouse.click(door.x, door.y);
    await gm.waitForTimeout(2000);
    await gm.mouse.click(door.x, door.y);
    await gm.waitForTimeout(2000);
    await roomsPicture(player, 'dyson-player-found');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Changing the campaign

async function serve() {
  const api = await request.newContext({ baseURL: base });
  const campaignDir = campaignDirOf(names[0]);
  const campaign = await putCampaign(api, campaignDir);
  const save = join(work, 'save');
  rmSync(save, { force: true });
  console.log(`
The tutorial campaign "${campaign.sessionName}" is on the server. Open it as its GM in a browser:

  ${base}${gmLink(campaign)}

and players join with ${base}/#/join/${campaign.joinCode} (they get no PCs: the campaign keeps nobody's).
Change it on the board, then press Enter here (or create target/tutorial/save) to save it back to
${campaignDir}. Ctrl-C leaves the folder as it was.`);
  await new Promise((resolve) => {
    process.stdin.once('data', resolve);
    const poll = setInterval(() => existsSync(save) && (clearInterval(poll), resolve()), 500);
  });
  // The import made the GM, not this request's login: it comes in as them, with their key.
  const headers = await csrf(api);
  await ok(
    await api.post('/api/sessions/join', {
      headers,
      data: { joinCode: campaign.joinCode, displayName: campaign.displayName, rejoinKey: campaign.rejoinKey },
    }),
    'entering the campaign as its GM',
  );
  await saveCampaign(api, campaign.sessionId, campaignDir);
  console.log(`Saved: see git diff ${campaignDir}`);
  await api.dispose();
  process.exit(0);
}

if (command === 'pictures') {
  await pictures();
  writeSizes();
} else if (command === 'serve') {
  await serve();
} else if (command === 'tidy') {
  tidy(names[0], campaignDirOf(names[1]));
} else {
  console.error(`Unknown command ${command}: pictures [name...], serve [campaign] or tidy <folder> [campaign]`);
  process.exit(1);
}
