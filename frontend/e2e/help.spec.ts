import { expect, test } from '@playwright/test';

test('the help starts with the two paths, keeps its contents beside it, and links into its sections', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Help, account and support' })
    .getByRole('link', { name: 'Help' })
    .click();

  await expect(page.getByRole('heading', { name: "I'm a player" })).toBeVisible();
  // Its pictures load: every one is in frontend/public/help.
  const pictures = page.locator('article.guide img');
  expect(await pictures.count()).toBeGreaterThan(0);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  const contents = page.getByRole('navigation', { name: 'Contents' });
  await expect(contents.getByRole('link', { name: 'Sheet layout' })).toBeVisible();

  // A step of the player's path takes them to its details, and the address names the section.
  await page.locator('article.guide').getByRole('link', { name: 'Rolling dice' }).first().click();
  await expect(page).toHaveURL(/#\/help#rolling-dice$/);
  await expect(page.getByRole('heading', { name: 'Rolling dice' })).toBeInViewport();
  // Scrolled far down, the contents are still in view, the section being read marked.
  await expect(contents.getByRole('link', { name: 'Maps', exact: true })).toBeInViewport();
  await expect(contents.locator('a[aria-current]')).toHaveText('Rolling dice');

  // Such an address opens the help at its section, in this tab (which loads nothing anew) and in a new one.
  await page.goto('/#/help#sheet-layout-gm');
  await expect(page.getByRole('heading', { name: 'Sheet layout GM' })).toBeInViewport();
  const fresh = await page.context().newPage();
  await fresh.setViewportSize({ width: 1400, height: 900 });
  await fresh.goto('/#/help#floors-gm');
  await expect(fresh.getByRole('heading', { name: 'Floors GM' })).toBeInViewport();
  expect(errors).toEqual([]);
});

test('on a narrow window the contents fold up above the guide', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.goto('/#/help');
  const contents = page.getByRole('navigation', { name: 'Contents' });
  const fogOfWar = contents.getByRole('link', { name: 'Fog of war' });
  await expect(fogOfWar).toBeHidden();

  await contents.getByText('Contents').click();
  await fogOfWar.click();
  await expect(page).toHaveURL(/#\/help#fog-of-war$/);
  await expect(page.getByRole('heading', { name: 'Fog of war', exact: true })).toBeInViewport();
  await expect(fogOfWar).toBeHidden();
});
