// The tutorial campaign's generator (see README.md), run by generate.sh with the app at the address given:
//   node generate.mjs <address> pictures [name...]   takes the help's pictures (all, or those named)
//   node generate.mjs <address> serve                 opens the campaign to change in the app, then saves it here
// Run from frontend/, whose packages have Playwright.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, request } = createRequire(`${process.cwd()}/package.json`)('playwright');

const here = dirname(fileURLToPath(import.meta.url));
/** The campaign, as a campaign download unzipped: campaign.json and images/. */
const campaignDir = join(here, 'campaign');
const helpDir = join(here, '../../../../frontend/public/help');
const work = join(here, '../../../../target/tutorial');
const [base, command = 'pictures', ...names] = process.argv.slice(2);

/** The campaign's name, also when it is made anew. */
const CAMPAIGN = 'The Sunken Keep';
/** The GM, and the player who plays Brannoc. */
const GM = 'Gwen';
const PLAYER = 'Alice';
/** The GM's way in, as the app's rejoin links are: the code, their key, and their name for the form. */
const gmLink = (campaign) =>
  `/#/join/${campaign.joinCode}?key=${encodeURIComponent(campaign.rejoinKey)}` +
  `&name=${encodeURIComponent(campaign.displayName)}`;
/** Pictures are taken at twice the screen's size, and shown at half of it by the help. */
const SHOT = { type: 'jpeg', quality: 85 };

// ---------------------------------------------------------------------------------------------------------------
// The campaign on the server

/** The campaign folder as a campaign download (a zip), to import. */
function campaignZip() {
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
async function putCampaign(api) {
  const headers = await csrf(api);
  if (!existsSync(join(campaignDir, 'campaign.json'))) {
    const made = await api.post('/api/sessions', { headers, data: { sessionName: CAMPAIGN, displayName: GM } });
    return ok(made, 'making the campaign');
  }
  const imported = await api.post('/api/admin/sessions/import', {
    headers,
    multipart: { file: { name: 'campaign.zip', mimeType: 'application/zip', buffer: campaignZip() } },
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
async function saveCampaign(api, sessionId) {
  const download = await api.get(`/api/admin/sessions/${sessionId}/export`);
  if (!download.ok()) {
    throw new Error(`downloading the campaign: ${download.status()}`);
  }
  const zip = join(mkdtempSync(join(tmpdir(), 'tutorial-')), 'campaign.zip');
  writeFileSync(zip, await download.body());
  rmSync(campaignDir, { recursive: true, force: true });
  execFileSync('unzip', ['-q', zip, '-d', campaignDir]);
}

// ---------------------------------------------------------------------------------------------------------------
// Pages

const context = (browser) =>
  browser.newContext({ baseURL: base, viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });

async function connected(page) {
  await page.getByRole('status', { name: 'Connected' }).waitFor({ timeout: 30_000 });
}

/** Shows the section of the board's side panels, unless it is shown. */
async function show(page, section) {
  const icon = page.getByRole('button', { name: `${section} section`, exact: true });
  if ((await icon.getAttribute('aria-pressed')) !== 'true') {
    await icon.click();
  }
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
  {
    // The GM makes a game of their own first, as a newcomer does: the pictures of making one, and the name the
    // tutorial campaign's GM gets when they import it (the name they have in the game they are in).
    let gm = await (await context(browser)).newPage();
    await gm.goto('/');
    const tools = gm.locator('details.gm-tools');
    if (!(await tools.evaluate((d) => d.open))) {
      await tools.locator('summary').click();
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
    await form.getByLabel('Name', { exact: true }).fill('Mira');
    await form.getByLabel('Controlled by').selectOption({ label: PLAYER });
    await settle(gm);
    await picture('pc-controlled-by', (path) => form.screenshot({ path, ...SHOT }));
    await form.getByRole('button', { name: 'Cancel' }).click();

    // The GM gives Brannoc to the player: selects him in PCs/NPCs and picks who controls him.
    await show(gm, 'PCs/NPCs');
    await gm.getByRole('button', { name: 'Select Brannoc', exact: true }).click();
    await gm.locator('app-selected-token-panel').getByRole('button', { name: 'Edit Brannoc' }).click();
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
    await player.getByRole('button', { name: 'Select Brannoc', exact: true }).dblclick({ delay: 150 });
    await player.waitForTimeout(800);
    const sheet = player.getByRole('button', { name: 'Sheet section', exact: true });
    if ((await sheet.getAttribute('aria-pressed')) === 'true') {
      await sheet.click(); // an empty sheet says nothing here
    }
    const roller = player.locator('form.roller');
    await roller.locator('input.notation-field').fill('d20');
    await roller.getByRole('button', { name: 'Roll', exact: true }).click();
    await player.locator('app-dice-panel li').filter({ hasText: 'd20' }).first().waitFor();
    await player.waitForTimeout(1500);
    await settle(player);
    await player.mouse.move(700, 880);
    await picture('player-board', (path) => player.screenshot({ path, ...SHOT }));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Changing the campaign

async function serve() {
  const api = await request.newContext({ baseURL: base });
  const campaign = await putCampaign(api);
  const save = join(work, 'save');
  rmSync(save, { force: true });
  console.log(`
The tutorial campaign "${campaign.sessionName}" is on the server. Open it as its GM in a browser:

  ${base}${gmLink(campaign)}

and players join with ${base}/#/join/${campaign.joinCode} (they get no PCs: the campaign keeps nobody's).
Change it on the board, then press Enter here (or create target/tutorial/save) to save it back to
src/test/resources/tutorial/campaign. Ctrl-C leaves the folder as it was.`);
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
  await saveCampaign(api, campaign.sessionId);
  console.log('Saved: see git diff src/test/resources/tutorial/campaign');
  await api.dispose();
  process.exit(0);
}

if (command === 'pictures') {
  await pictures();
} else if (command === 'serve') {
  await serve();
} else {
  console.error(`Unknown command ${command}: pictures [name...] or serve`);
  process.exit(1);
}
