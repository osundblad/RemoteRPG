import { expect, type Page, test } from '@playwright/test';

/** The page is scrolled to there, and stays there. */
async function expectScrolledTo(page: Page, to: number): Promise<void> {
  const y = () => page.evaluate(() => window.scrollY);
  await expect.poll(y).toBe(to);
  await page.waitForTimeout(300);
  expect(await y()).toBe(to);
}

test('a page opens at its top, and Back returns to where the one before was left', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Background generator' });
  await link.scrollIntoViewIfNeeded();
  const left = await page.evaluate(() => window.scrollY);
  expect(left).toBeGreaterThan(0);

  await link.click();
  await expect(page.getByRole('heading', { name: 'Background generator' })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.goBack();
  await expect(link).toBeInViewport();
  await expectScrolledTo(page, left);
});

test('Back and Forward each find the page where it was left, and so does a reload', async ({
  page,
}) => {
  const scrollTo = (to: number) => page.evaluate((top) => window.scrollTo(0, top), to);
  const heading = (name: string) => page.getByRole('heading', { name, exact: true, level: 1 });
  await page.goto('/#/help');
  await expect(heading('RemoteRPG help')).toBeVisible();
  await scrollTo(3000);
  await page.evaluate(() => (location.hash = '#/terms'));
  await expect(page.locator('app-terms-page h1')).toBeVisible();
  await expectScrolledTo(page, 0);

  await page.goBack();
  await expectScrolledTo(page, 3000);
  await page.goForward();
  await expect(page.locator('app-terms-page h1')).toBeInViewport();
  await expectScrolledTo(page, 0);
  await scrollTo(200);
  await page.goBack();
  await expectScrolledTo(page, 3000);
  await page.goForward();
  await expectScrolledTo(page, 200);

  await page.reload();
  await expectScrolledTo(page, 200);
});

test('a reload finds the place again on a page that is slow to be drawn', async ({ page }) => {
  await page.goto('/#/terms');
  await expect(page.locator('app-terms-page h1')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 200));
  // The app's code comes long after the browser has loaded the page it is started from.
  await page.route('**/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.reload();
  await expectScrolledTo(page, 200);

  // Impatient: once more before the app is there
  await page.reload({ waitUntil: 'commit' });
  await page.reload();
  await expectScrolledTo(page, 200);
});

test('a reload finds the place again among pictures that come late', async ({ page }) => {
  const inWindow = () =>
    page.evaluate(() => {
      const texts = [...document.querySelectorAll('h2, h3, p')];
      return texts.find((text) => text.getBoundingClientRect().top >= 100)?.textContent;
    });
  await page.goto('/#/help');
  await expect(page.getByRole('heading', { name: 'RemoteRPG help' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => window.scrollTo(0, 3000));
  await expectScrolledTo(page, 3000);
  await page.waitForLoadState('networkidle');
  const text = await inWindow();

  await page.route(/\.(webp|png|jpe?g|svg)$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await page.reload();
  await page.waitForLoadState('networkidle');

  await expectScrolledTo(page, 3000);
  expect(await inWindow()).toBe(text);
});

test('a link to a section of the help opens it there', async ({ page }) => {
  await page.goto('/#/about');
  await page.evaluate(() => (location.hash = '#/help#maps'));
  await expect(page.getByRole('heading', { name: 'Maps', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
