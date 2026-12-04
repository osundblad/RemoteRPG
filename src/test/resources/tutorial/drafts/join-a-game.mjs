// Draft: run from frontend/ as `node ../src/test/resources/tutorial/drafts/<file> <out dir>` (Playwright from frontend).
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.cwd()}/package.json`)('playwright');
const out = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
  ignoreHTTPSErrors: true, // stage's certificate comes from Caddy's local CA
});
await page.goto('https://stage.eris.se/');
const card = page.locator('form.join');
await card.getByLabel('Invitation code').fill('K7QM4XRT');
await card.getByLabel('Your name').fill('Alice');
await card.getByLabel('Your name').blur();
await page.mouse.move(0, 0);
await page.waitForTimeout(600); // the picture behind the card
await card.screenshot({ path: `${out}/join-a-game.jpg`, type: 'jpeg', quality: 85 });
const box = await card.boundingBox();
console.log('card', Math.round(box.width), 'x', Math.round(box.height), 'css px; button enabled:', await card.getByRole('button', { name: 'Join game' }).isEnabled());
await browser.close();
