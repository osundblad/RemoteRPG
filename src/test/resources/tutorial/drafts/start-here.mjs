// Takes the help's five Start here pictures from the app on the one-off server (port 4399 in front of 18199).
// Draft: run from frontend/ as `node ../src/test/resources/tutorial/drafts/<file> <out dir>` (Playwright from frontend).
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.cwd()}/package.json`)('playwright');

const out = process.argv[2];
const base = 'http://localhost:4399';
const shot = { type: 'jpeg', quality: 85 };
const browser = await chromium.launch();
const context = () =>
  browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });

async function show(page, section) {
  const icon = page.getByRole('button', { name: `${section} section`, exact: true });
  if ((await icon.getAttribute('aria-pressed')) !== 'true') {
    await icon.click();
  }
}

async function visibleBoard(page) {
  const box = await page.locator('.canvas canvas').boundingBox();
  const cover = await page.locator('.body').evaluate((body) => {
    const style = getComputedStyle(body);
    const px = (name) => parseFloat(style.getPropertyValue(name)) || 0;
    return { left: px('--cover-left'), right: px('--cover-right') };
  });
  return { x: box.x + cover.left, y: box.y, width: box.width - cover.left - cover.right, height: box.height };
}

async function connected(page) {
  await page.getByRole('status', { name: 'Connected' }).waitFor({ timeout: 30_000 });
}

// 1. Game Master tools, a campaign name typed in.
const gm = await (await context()).newPage();
await gm.goto(`${base}/`);
const tools = gm.locator('details.gm-tools');
if (!(await tools.evaluate((d) => d.open))) {
  await tools.locator('summary').click();
}
const create = gm.locator('form.create');
await create.getByLabel('Campaign name').fill('The Sunken Keep');
await create.getByLabel('Your name').fill('Gwen');
await create.getByLabel('Your name').blur();
await gm.mouse.move(0, 0);
await gm.waitForTimeout(300);
await tools.screenshot({ path: `${out}/gm-tools.jpg`, ...shot });
await create.getByRole('button', { name: /Create game/ }).click();
await connected(gm);

// 2. The Getting started card on the empty board, with some of the board around it.
const card = gm.getByRole('region', { name: 'Getting started' });
await card.waitFor();
await gm.waitForTimeout(1200);
const c = await card.boundingBox();
const pad = 28;
await gm.screenshot({
  path: `${out}/getting-started.jpg`,
  clip: { x: c.x - pad, y: c.y - pad, width: c.width + 2 * pad, height: c.height + 2 * pad },
  ...shot,
});

// 3. A player joins with the code; the GM's People box shows the invite and the people in the game.
const people = gm.getByRole('button', { name: 'People', exact: true });
await people.click();
const code = (await gm.getByRole('region', { name: 'Invite players' }).locator('code').innerText()).trim();
await people.click();
const player = await (await context()).newPage();
await player.goto(`${base}/#/join/${code}`);
await player.locator('form.join').getByLabel('Your name').fill('Alice');
await player.locator('form.join').getByRole('button', { name: /Join game/ }).click();
await connected(player);
await people.click();
const box = gm.locator('.people-box');
await box.getByText('Alice').first().waitFor();
await gm.mouse.move(0, 0);
await gm.waitForTimeout(400);
await box.screenshot({ path: `${out}/invite.jpg`, ...shot });
await people.click();

// 4. The form for a new PC, Alice's. It goes to the map's corner; the GM centres on it, makes a room beside it (a
//    plank floor, walls round it) and drags the PC into the room.
await gm.getByRole('button', { name: "Got it, don't show this again" }).click();
await show(gm, 'PCs/NPCs');
await gm.getByRole('button', { name: 'New PC' }).click();
await gm.getByLabel('Name', { exact: true }).fill('Brannoc');
await gm.getByLabel('Controlled by').selectOption({ label: 'Alice' });
await gm.getByLabel('Name', { exact: true }).blur();
await gm.mouse.move(0, 0);
await gm.waitForTimeout(400);
await gm.locator('app-add-token-panel').screenshot({ path: `${out}/pc-controlled-by.jpg`, ...shot });
await gm.getByRole('button', { name: 'Add to board' }).click();
await gm.waitForTimeout(800);
const cancel = gm.locator('app-add-token-panel').getByRole('button', { name: 'Cancel' });
if (await cancel.isVisible()) {
  await cancel.click();
}
await gm.getByRole('button', { name: 'Select Brannoc', exact: true }).dblclick({ delay: 150 });
await gm.waitForTimeout(800);
const area = await visibleBoard(gm);
const cx = area.x + area.width / 2;
const cy = area.y + area.height / 2;
const at = (fx, fy) => [cx + area.width * fx, cy + area.height * fy];
await show(gm, 'Floors');
await gm.getByRole('button', { name: 'Rectangular floor' }).click();
await gm.mouse.click(...at(0.01, 0.01), { delay: 60 });
await gm.waitForTimeout(450);
await gm.mouse.click(...at(0.3, 0.44), { delay: 60 });
await gm.waitForTimeout(2500); // the planks' texture is made the first time
await show(gm, 'Walls');
await gm.getByRole('button', { name: 'Rectangle room', exact: true }).click();
await gm.mouse.click(...at(0.01, 0.01), { delay: 60 });
await gm.waitForTimeout(450);
await gm.mouse.click(...at(0.3, 0.44), { delay: 60 });
await gm.keyboard.press('Escape');
await show(gm, 'Play');
await gm.getByRole('button', { name: 'Move', exact: true }).click();
await gm.mouse.move(cx, cy);
await gm.mouse.down();
await gm.mouse.move(...at(0.15, 0.22), { steps: 12 });
await gm.mouse.up();
await gm.waitForTimeout(1200);
await gm.screenshot({ path: `${out}/debug-gm.png` });

// 5. Alice's board: her PC selected in its room, its row in PCs/NPCs, a roll in Dice.
await show(player, 'PCs/NPCs');
await player.getByRole('button', { name: 'Select Brannoc', exact: true }).dblclick({ delay: 150 });
await player.waitForTimeout(800);
const sheet = player.getByRole('button', { name: 'Sheet section', exact: true });
if ((await sheet.getAttribute('aria-pressed')) === 'true') {
  await sheet.click(); // its empty sheet says nothing here
}
const roller = player.locator('form.roller');
await roller.locator('input.notation-field').fill('d20');
await roller.getByRole('button', { name: 'Roll', exact: true }).click();
await player.locator('app-dice-panel li').filter({ hasText: 'd20' }).first().waitFor();
await player.waitForTimeout(1500);
await player.mouse.move(700, 880);
await player.waitForTimeout(400);
await player.screenshot({ path: `${out}/player-board.jpg`, ...shot });

console.log('code', code);
await browser.close();
