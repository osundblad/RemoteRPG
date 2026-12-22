import { expect, Page, test } from '@playwright/test';

/** Waits until every picture of the guide shown has loaded: each one is in frontend/public. */
async function picturesLoad(page: Page): Promise<void> {
  const pictures = page.locator('article.guide img');
  expect(await pictures.count()).toBeGreaterThan(0);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
  }
}

test('the step-by-step guides lead from the help, one guide to the next, into the help and back home', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/#/help');
  // The link in the bar at the top; Start here has one too, in a sentence.
  await page.getByRole('link', { name: 'Step-by-step guides', exact: true }).click();

  await expect(page).toHaveURL(/#\/guide$/);
  await expect(
    page
      .getByRole('list', { name: 'Running the game' })
      .getByRole('link', { name: 'Initiative and fights' }),
  ).toBeVisible();
  const first = page.getByRole('list', { name: 'First steps' });
  await first.getByRole('link', { name: 'Start a game and invite your players' }).click();

  await expect(page).toHaveURL(/#\/guide\/start-a-game$/);
  await expect(page.getByText('Step 1 of 20')).toBeVisible();
  await picturesLoad(page);
  // Next, at the bottom, opens the next guide at its top.
  await page
    .getByRole('link', { name: 'Next in the suggested order: Tokens and a background →' })
    .click();
  await expect(page).toHaveURL(/#\/guide\/first-game$/);
  await expect(page.getByRole('heading', { name: 'Tokens and a background' })).toBeInViewport();
  await picturesLoad(page);
  await expect(page.getByText('★ You can play now.')).toBeVisible();

  // A link into the help opens it at its section.
  await page.locator('article.guide').getByRole('link', { name: 'Rolling dice' }).click();
  await expect(page).toHaveURL(/#\/help#rolling-dice$/);
  await expect(page.getByRole('heading', { name: 'Rolling dice' })).toBeInViewport();

  // Every support page has the way back into the app at its top and its bottom: home, for a tab in no game.
  const home = page.getByRole('link', { name: 'Back to the home page' });
  await expect(home).toHaveCount(2);
  await home.last().click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('heading', { name: 'RemoteRPG', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Dyson hatching guide opens from its card under Walls, doors and fog of war, its pictures there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/#/guide');
  const map = page.getByRole('list', { name: 'Your map' });
  const walls = map
    .getByRole('listitem')
    .filter({ hasText: 'Walls, doors and fog of war' })
    .first();
  await walls.getByRole('link', { name: 'Dyson hatching' }).click();
  await expect(page).toHaveURL(/#\/guide\/dyson-hatching$/);
  await expect(page.getByText('Step 17 of 20')).toBeVisible();
  // The rooms alone, what the hatching needs, the GM's board, and a player's before and after the secret door.
  await expect(page.locator('article.guide img[srcset*="help/dyson-"]')).toHaveCount(5);
  await picturesLoad(page);
});

test('every guide opens from the overview, with its pictures', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/#/guide');
  const cards = page.locator('.tree .card a');
  await expect(cards).toHaveCount(21);
  const addresses = await cards.evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
  for (const address of addresses) {
    await page.goto(`/${address}`);
    await expect(page.locator('article.guide h1')).toBeVisible();
    if (await page.locator('article.guide img').count()) {
      await picturesLoad(page);
    }
  }
  expect(errors).toEqual([]);
});

test('on a narrow window the map of the guides fits without scrolling sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/guide');
  await expect(page.getByText('Hit points', { exact: true })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
