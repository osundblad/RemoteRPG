// The travel maps' pictures (guides/travel-maps.md and the help's Travel maps), taken from the campaign in travel/ by
// generate.mjs, which hands over the browser and what it does on every page. The party travels from Hollowmere to
// Elkwater; the way on is then shown to the GM, and the land they know to a player.

/** The land's columns and rows, and where the party starts, where it goes first and where the way shown leads. */
const COLUMNS = 15;
const ROWS = 10;
const HOLLOWMERE = { column: 5, row: 6 };
const ELKWATER = { column: 9, row: 3 };
const SALTWICK = { column: 4, row: 8 };

/** A flat-top hex's radius, 70 pixels across its flat sides (core/hexes.ts). */
const RADIUS = 70 / Math.sqrt(3);
const LAND = {
  x: 0,
  y: 0,
  width: Math.ceil(2 * RADIUS + 1.5 * RADIUS * (COLUMNS - 1)),
  height: 70 * ROWS + 35,
};
/** The middle of a hex, in the board's pixels. */
const middleOf = ({ column, row }) => ({
  x: RADIUS + 1.5 * RADIUS * column,
  y: 35 + 70 * (row + (column % 2) / 2),
});

const PLAYER = 'Alice';

/** The pictures' type and quality, as the help's others (see generate.mjs). */
const SHOT = { type: 'jpeg', quality: 85 };

/** Every picture taken here, so generate.mjs knows whose one asked for by name is. */
export const TRAVEL_PICTURES = ['travel-gm', 'travel-player'];

/** Takes the pictures asked for. {@code tools} as for practicePictures; {@code enter} opens the campaign in travel/. */
export async function travelPictures(tools) {
  const { browser, context, enter, join, show, settle, frameBoard, wanted, picture } = tools;
  const gm = await (await context(browser)).newPage();
  gm.setDefaultTimeout(15_000);
  const campaign = await enter(gm);
  await gm.getByRole('tab', { name: 'The Northern Vale', exact: true }).click();
  await gm.waitForTimeout(1000);

  /** The GM picks a hex with Travel in hand. */
  const pick = async (hex) => {
    const at = await frameBoard(gm, LAND);
    await show(gm, 'Travel');
    const middle = at(middleOf(hex));
    await gm.mouse.click(middle.x, middle.y);
    await gm.getByRole('group', { name: 'The hex picked' }).waitFor();
  };
  await pick(HOLLOWMERE);
  await gm.getByRole('button', { name: 'Start here' }).first().click();
  await pick(ELKWATER);
  await gm.getByRole('button', { name: 'Travel', exact: true }).last().click();
  await gm.getByText(/The party traveled/).first().waitFor({ timeout: 30_000 });
  await gm.locator('app-notice-card').getByRole('button', { name: 'Dismiss' }).first().click();

  /** The tools on the left and the land, without the panel on the right. */
  const landPicture = async (page, name) => {
    // By the canvas: a player who is shown one map has no tabs.
    const { x, y, width, height } = await page.locator('.canvas canvas').boundingBox();
    const panel = await page
      .locator('.body')
      .evaluate((body) => parseFloat(getComputedStyle(body).getPropertyValue('--cover-right')) || 0);
    await settle(page);
    const clip = { x: 0, y, width: x + width - panel, height };
    await picture(name, (path) => page.screenshot({ path, clip, ...SHOT }));
  };

  if (wanted('travel-gm')) {
    await pick(SALTWICK);
    await landPicture(gm, 'travel-gm');
  }
  if (wanted('travel-player')) {
    const player = await (await context(browser)).newPage();
    await join(player, campaign, PLAYER);
    await player.waitForTimeout(1000);
    await frameBoard(player, LAND);
    await show(player, 'Travel');
    await landPicture(player, 'travel-player');
  }
}
