// The pictures of the step-by-step guides, taken from the practice game (practice/, see README.md) by generate.mjs,
// which hands over the browser and what it does on every page. The GM goes through the maps, and a player joins for
// what only a player sees. A picture asked for by name is taken with only the scenes it needs.

/** The practice game's boards (practice/campaign.json), each just its rooms: its corner and size, in its own pixels. */
const CRYPT = { x: 420, y: 280, width: 770, height: 350 };
const INN = { x: 420, y: 280, width: 560, height: 350 };
const VILLAGE = { x: 0, y: 0, width: 1120, height: 700 };
const CELLAR = { x: 420, y: 280, width: 840, height: 490 };
/** Where the crypt's goblins stand: Gnash far in, Goblin 1 straight behind the door. */
const GNASH = { x: 1085, y: 385 };
const GOBLIN = { x: 945, y: 385 };
/** Where the player view's Preview PC starts, in the board's corner, and a free spot in the crypt's second room. */
const PREVIEW_PC = { x: 455, y: 315 };
const SECOND_ROOM = { x: 945, y: 525 };
/** The door between the crypt's rooms, in its middle. */
const DOOR = { x: 840, y: 385 };
/** The part of the village round its cottage, with the road below it. */
const COTTAGE = { x: 210, y: 90, width: 420, height: 500 };
/** How much a picture of a board takes with it outside its edge, in board pixels: the outer half of the walls there. */
const EDGE = 10;

const PLAYER = 'Alice';

/** The pictures' type and quality, as the help's others (see generate.mjs). */
const SHOT = { type: 'jpeg', quality: 85 };

/** Every picture taken here, so generate.mjs knows whose one asked for by name is. */
export const PRACTICE_PICTURES = [
  'map-tabs',
  'objects',
  'roof-fade',
  'background-generator',
  'object-generator',
  'edit-sheet',
  'sheet-roll',
  'hit-points',
  'state-ring',
  'dice',
  'walls-gm',
  'walls-player',
  'preview-pc',
  'dark-map',
  'turn-rings',
  'your-turn',
  'random-table',
];

/**
 * Takes the pictures asked for. {@code tools} is what generate.mjs does on every page: context (a browser context of
 * the pictures' size), enter (the practice game, as its GM), join, putCardAway (Getting started), show (a section),
 * unfold (a part of the Map section), settle, frameBoard, widenPanel, and wanted and picture for the pictures by name.
 */
export async function practicePictures(tools) {
  const { browser, context, enter, join, putCardAway, wanted, picture } = tools;
  const { show, unfold, settle, frameBoard, widenPanel } = tools;
  const anyWanted = (...names) => names.some(wanted);
  const gm = await (await context(browser)).newPage();
  gm.setDefaultTimeout(15_000);
  const campaign = await enter(gm);
  await putCardAway(gm);
  await gm.waitForTimeout(1000);

  // --- What the scenes do

  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const openMap = async (page, name) => {
    await page.getByRole('tab', { name, exact: true }).click();
    await page.waitForTimeout(1000);
  };
  const backToBoard = async () => {
    await gm.locator('app-page-header a').filter({ hasText: 'Board' }).first().click();
    await gm.getByRole('status', { name: 'Connected' }).waitFor();
    await gm.waitForTimeout(1000);
  };
  /** Folds away a section of the side panels, so the board has more room. */
  const hide = async (page, section) => {
    if (await button(page, `${section} section`).count()) await show(page, section, false);
  };
  /** Closes what is open over the board, and selects nothing: a click on the canvas above the board, in a corner. */
  const clear = async (page) => {
    await page.keyboard.press('Escape');
    const at = await frameBoard(page, CRYPT);
    const above = at({ x: CRYPT.x, y: CRYPT.y - 60 });
    await page.mouse.click(above.x, above.y);
    await page.waitForTimeout(400);
  };
  /** Where a part of the board is on the screen, with the function frameBoard gives. */
  const clipOf = (at, area, edge = EDGE) => {
    const from = at({ x: area.x - edge, y: area.y - edge });
    const to = at({ x: area.x + area.width + edge, y: area.y + area.height + edge });
    return { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y };
  };
  /** A picture of the board alone, or of a part of it. */
  const boardPicture = async (page, name, board, area = board, edge = EDGE) => {
    if (!wanted(name)) return;
    const at = await frameBoard(page, board);
    await settle(page);
    await picture(name, (path) => page.screenshot({ path, clip: clipOf(at, area, edge), ...SHOT }));
  };
  /** A picture of the board and what is beside it on the right, below the map tabs. */
  const boardAndPanel = async (page, name, board) => {
    if (!wanted(name)) return;
    const at = await frameBoard(page, board);
    await settle(page);
    const edge = clipOf(at, board);
    const tabs = await page.locator('app-map-tabs').boundingBox();
    const top = tabs.y + tabs.height;
    const { width, height } = page.viewportSize();
    const x = edge.x - 16;
    await picture(name, (path) =>
      page.screenshot({ path, clip: { x, y: top, width: width - x, height: height - top }, ...SHOT }),
    );
  };
  const select = async (name) => {
    await show(gm, 'PCs/NPCs');
    await button(gm, `Select ${name}`).click();
    await gm.waitForTimeout(500);
  };
  /** Gives a PC to a player, in its edit form. */
  const give = async (name, playerName) => {
    await select(name);
    const panel = gm.locator('app-selected-token-panel');
    await button(panel, `Edit ${name}`).click();
    await gm.getByLabel('Controlled by').selectOption({ label: playerName });
    await gm.waitForTimeout(500);
    await button(panel, 'Done').click();
    await clear(gm);
  };
  /** Shows an NPC of the open map to the players, unless they see it already. */
  const reveal = async (name) => {
    await show(gm, 'PCs/NPCs');
    const hidden = button(gm, `Reveal ${name}`);
    const shown = button(gm, `Hide ${name}`);
    await hidden.or(shown).waitFor();
    if (await hidden.count()) await hidden.click();
    await shown.waitFor();
  };
  const updateFog = async () => {
    await show(gm, 'Play');
    await button(gm, 'Update FoW').click();
    await gm.waitForTimeout(800);
  };
  let doorOpen = false;
  /** Opens the crypt's door, or closes it again: a click on it, with Move in hand. */
  const setDoor = async (open) => {
    if (doorOpen === open) return;
    const at = await frameBoard(gm, CRYPT);
    const door = at(DOOR);
    await gm.mouse.click(door.x, door.y);
    await gm.waitForTimeout(1500);
    doorOpen = open;
  };
  /** A click on the board with a key held. */
  const clickHolding = async (key, point) => {
    await gm.keyboard.down(key);
    await gm.mouse.click(point.x, point.y);
    await gm.keyboard.up(key);
    await gm.waitForTimeout(800);
  };
  let player = null;
  /** The player, who joins for the first scene that needs them, and plays Lina and Brom. */
  const alice = async () => {
    if (player) return player;
    player = await (await context(browser)).newPage();
    player.setDefaultTimeout(15_000);
    await join(player, campaign, PLAYER);
    await openMap(gm, 'Crypt');
    await give('Lina', PLAYER);
    await give('Brom', PLAYER);
    await button(gm, `Put away the notice about ${PLAYER}`).click();
    await player.waitForTimeout(800);
    return player;
  };

  // --- The maps

  await hide(gm, 'Walls');
  await hide(gm, 'Sheet');
  if (wanted('map-tabs')) {
    const row = await gm.locator('app-map-tabs').boundingBox();
    const last = await button(gm, 'Delete map Cellar').boundingBox();
    await settle(gm);
    await picture('map-tabs', (path) =>
      gm.screenshot({ path, clip: { ...row, width: last.x + last.width + 24 - row.x }, ...SHOT }),
    );
  }

  if (wanted('objects')) {
    await openMap(gm, 'Inn');
    await show(gm, 'Objects');
    await boardAndPanel(gm, 'objects', INN);
  }

  if (anyWanted('roof-fade', 'background-generator', 'object-generator')) {
    await openMap(gm, 'Village');
    await boardPicture(gm, 'roof-fade', VILLAGE, COTTAGE, 0);

    if (wanted('background-generator')) {
      await show(gm, 'Map');
      await gm.getByRole('group', { name: 'Background' }).getByText('Edit...', { exact: true }).click();
      await gm.locator('app-background-designer canvas').waitFor();
      await gm.waitForTimeout(3000);
      // The road, picked in the list of features: its points and its settings show.
      await button(gm, 'Select').first().click();
      await gm.locator('li').filter({ hasText: 'Road' }).getByText('Road', { exact: true }).click();
      await gm.waitForTimeout(1000);
      await settle(gm);
      await picture('background-generator', (path) => gm.screenshot({ path, ...SHOT }));
      await backToBoard();
    }

    if (wanted('object-generator')) {
      await show(gm, 'Objects');
      // The designs are drawn by chance: the same chance every time, for the same picture.
      await gm.evaluate(() => {
        let state = 20;
        Math.random = () => (state = (state * 16807) % 2147483647) / 2147483647;
      });
      await gm.getByRole('link', { name: 'Make objects' }).click();
      const add = button(gm, 'Add to the set');
      await add.waitFor();
      for (const kind of ['Trees', 'Furniture', 'Buildings']) {
        await gm.getByRole('tab', { name: kind, exact: true }).click();
        await gm.waitForTimeout(1500);
        if (kind === 'Buildings') {
          // As the guide's Try it asks: one the PCs can walk into.
          await gm.getByLabel('Shown').selectOption({ label: 'Inside, with the roof over the tokens' });
          await gm.waitForTimeout(1500);
        }
        await add.click();
        await gm.waitForTimeout(1500);
      }
      await settle(gm);
      await picture('object-generator', (path) => gm.screenshot({ path, ...SHOT }));
      await backToBoard();
    }
  }

  // --- The characters

  await openMap(gm, 'Crypt');
  await show(gm, 'PCs/NPCs');
  if (anyWanted('edit-sheet', 'sheet-roll')) {
    await show(gm, 'Sheet');
    await select('Brom');
    if (wanted('edit-sheet')) {
      await button(gm, 'Edit sheet').first().click();
      const form = gm.getByRole('group', { name: 'Edit sheet' }).last();
      await form.waitFor();
      await settle(gm);
      // The stats and the skills, what the guide is about: not the gear and the weapons below them.
      const box = await form.boundingBox();
      const skills = await button(form, 'Add skill').boundingBox();
      const stats = await form.getByLabel('Strength', { exact: true }).boundingBox();
      const top = stats.y - 42;
      const height = skills.y + skills.height + 10 - top;
      await picture('edit-sheet', (path) =>
        gm.screenshot({ path, clip: { x: box.x - 2, y: top, width: box.width + 4, height }, ...SHOT }),
      );
      await gm.locator('app-sheet-window').getByRole('button', { name: /^Close/ }).first().click();
      await gm.waitForTimeout(500);
    }
    if (wanted('sheet-roll')) {
      // Rolled until it succeeds, as the guide asks: the last roll is on top.
      const rolls = gm.locator('app-dice-panel li');
      for (let tries = 0; tries < 20; tries++) {
        await gm.getByRole('button', { name: /^(Roll )?Axe/ }).first().click();
        await gm.waitForTimeout(900);
        if (/Success/.test(await rolls.allTextContents().then((texts) => texts.at(-1) ?? ''))) break;
      }
      await frameBoard(gm, CRYPT);
      await settle(gm);
      await picture('sheet-roll', (path) => gm.screenshot({ path, ...SHOT }));
    }
    await hide(gm, 'Sheet');
    await clear(gm);
  }

  if (wanted('hit-points')) {
    await reveal('Gnash');
    const at = await frameBoard(gm, CRYPT);
    const gnash = at(GNASH);
    await clickHolding('Meta', gnash);
    const box = gm.getByPlaceholder('3 damage, +3 heals');
    await box.fill('4');
    await box.press('Enter');
    await gm.waitForTimeout(800);
    await settle(gm);
    // The token and the box beside it, down to where the points are typed.
    const typed = await box.boundingBox();
    const [x, y] = [gnash.x - 60, gnash.y - 85];
    const clip = { x, y, width: typed.x + typed.width + 14 - x, height: typed.y + typed.height + 14 - y };
    await picture('hit-points', (path) => gm.screenshot({ path, clip, ...SHOT }));
    await clear(gm);
  }

  if (anyWanted('state-ring')) {
    await unfold(gm, 'Turns and states');
    const states = gm.getByRole('checkbox', { name: 'Track states' });
    await gm.getByRole('checkbox', { name: 'Track turns' }).check();
    await states.check();
    await reveal('Goblin 1');
    const at = await frameBoard(gm, CRYPT);
    const goblin = at(GOBLIN);
    await clickHolding('Shift', goblin);
    await gm.getByRole('menuitemcheckbox', { name: /Stunned/ }).first().hover();
    await gm.waitForTimeout(1500);
    await picture('state-ring', (path) =>
      gm.screenshot({ path, clip: { x: goblin.x - 230, y: goblin.y - 190, width: 460, height: 380 }, ...SHOT }),
    );
    await clear(gm);
    await show(gm, 'Map');
    await states.uncheck();
    await gm.getByRole('checkbox', { name: 'Track turns' }).uncheck();
  }

  if (wanted('dice')) {
    const panel = gm.locator('app-dice-panel');
    // As wide as it is shown, and with the lists above it folded away, so the log has room; no higher than it needs.
    const resizer = await widenPanel(gm, panel);
    for (const section of ['PCs/NPCs', 'Map', 'Objects']) await hide(gm, section);
    const size = gm.viewportSize();
    await gm.setViewportSize({ width: size.width, height: 500 });
    const field = panel.locator('input.notation-field');
    const hidden = panel.getByRole('checkbox', { name: 'Hidden from players' });
    for (const [roll, secret] of [
      ['2d6+1', false],
      ['2d20kh1', false],
      ['d20', true],
    ]) {
      await hidden.setChecked(secret);
      await field.fill(roll);
      await button(panel, 'Roll').click();
      await gm.waitForTimeout(700);
    }
    await hidden.setChecked(false);
    await settle(gm);
    const box = await panel.boundingBox();
    const log = await panel.locator('li').first().boundingBox();
    const top = log.y - 12;
    await picture('dice', (path) =>
      gm.screenshot({
        path,
        clip: { x: box.x - 8, y: top, width: box.width + 16, height: box.y + box.height - top },
        ...SHOT,
      }),
    );
    await gm.setViewportSize(size);
    await resizer.dblclick();
    await show(gm, 'PCs/NPCs');
  }

  // --- What the players see

  if (anyWanted('walls-gm', 'walls-player')) {
    await reveal('Goblin 1');
    await boardPicture(gm, 'walls-gm', CRYPT);
    if (wanted('walls-player')) await boardPicture(await alice(), 'walls-player', CRYPT);
  }

  if (wanted('preview-pc')) {
    await openMap(gm, 'Crypt');
    await reveal('Goblin 1');
    // Through the open door: walls stop the Preview PC as they stop the players'. The players see nothing of the
    // second room yet, as the fog has not been updated.
    await setDoor(true);
    await button(gm, 'Player view').click();
    await gm.waitForTimeout(1000);
    await hide(gm, 'Sheet');
    const at = await frameBoard(gm, CRYPT);
    const [from, to] = [at(PREVIEW_PC), at(SECOND_ROOM)];
    await gm.mouse.move(from.x, from.y);
    await gm.mouse.down();
    const doorway = at(DOOR);
    await gm.mouse.move(doorway.x, doorway.y, { steps: 12 });
    await gm.mouse.move(to.x, to.y, { steps: 12 });
    await gm.mouse.up();
    await gm.waitForTimeout(1000);
    await settle(gm);
    await picture('preview-pc', (path) => gm.screenshot({ path, ...SHOT }));
    await button(gm, 'Back to GM view').click();
    await gm.waitForTimeout(800);
    await setDoor(false);
  }

  if (wanted('dark-map')) {
    const page = await alice();
    await openMap(gm, 'Cellar');
    await updateFog();
    const eye = button(gm, 'Show Cellar to players');
    await eye.click();
    await openMap(page, 'Cellar');
    await boardPicture(page, 'dark-map', CELLAR);
    await eye.click();
    await openMap(gm, 'Crypt');
  }

  if (anyWanted('turn-rings', 'your-turn')) {
    const page = await alice();
    await openMap(gm, 'Crypt');
    await reveal('Goblin 1');
    await reveal('Goblin 2');
    await reveal('Gnash');
    await setDoor(true);
    await updateFog();
    await show(gm, 'PCs/NPCs');
    await button(gm, 'Start fight').first().click();
    await button(gm.locator('app-combat-start'), 'Start fight').click();
    await gm.waitForTimeout(1000);
    const rest = button(gm, 'Roll the rest');
    if (await rest.count()) await rest.click();
    await gm.waitForTimeout(1000);
    const notice = page.getByRole('button', { name: 'End turn' });
    for (let turns = 0; turns < 6 && !(await notice.count()); turns++) {
      await gm.getByRole('button', { name: /^Next/ }).first().click();
      await gm.waitForTimeout(800);
    }
    await boardAndPanel(gm, 'turn-rings', CRYPT);
    if (wanted('your-turn')) {
      const { x, y, width, height } = clipOf(await frameBoard(page, CRYPT), CRYPT);
      await settle(page);
      // The board, and what is said above it.
      const top = (await notice.first().boundingBox()).y - 24;
      const clip = { x, y: top, width, height: y + height - top };
      await picture('your-turn', (path) => page.screenshot({ path, clip, ...SHOT }));
    }
  }

  // --- The tables

  if (wanted('random-table')) {
    await button(gm, 'Random tables').click();
    await gm.getByLabel('New project name').fill('Practice tables');
    await button(gm, 'Create project').click();
    await gm.getByTitle('Add a table', { exact: true }).click();
    await gm.getByLabel('New table name').fill('Rumors');
    await gm.keyboard.press('Enter');
    const rumors = [
      ['2', 'The miller is a werewolf'],
      ['1', 'There is gold under the old crypt'],
      ['3', 'Goblins have been seen on the river road'],
      ['1', 'The innkeeper waters down the ale'],
    ];
    for (const [i, [weight, text]] of rumors.entries()) {
      const result = gm.getByLabel(`Result of row ${i + 1}`, { exact: true });
      if (!(await result.count())) await button(gm, 'Add row').click();
      await result.fill(text);
      await gm.getByLabel(`Weight of row ${i + 1}`, { exact: true }).fill(weight);
    }
    await button(gm, 'Save').first().click();
    await gm.waitForTimeout(800);
    await gm.getByRole('complementary', { name: 'Roll' }).getByRole('button', { name: 'Roll', exact: true }).click();
    await gm.waitForTimeout(1000);
    await settle(gm);
    await picture('random-table', (path) => gm.screenshot({ path, ...SHOT }));
  }
}

/** The first game guide's pictures, taken on the practice game's River crossing map. */
export const FIRST_GAME_PICTURES = ['first-game-pc', 'first-game-board', 'first-game-player'];
/** The River crossing map's board: all of the sample picture River crossing. */
const RIVER = { x: 0, y: 0, width: 1536, height: 1024 };

/**
 * Takes the first game guide's pictures in a practice game of their own, so that nothing of the other scenes (rolls,
 * a fight) shows in them. The map is River crossing, the sample background the Getting started card points to, with
 * sample pictures for its tokens. The GM adds the third PC, Tobin, as the guide says: with a sample picture, for the
 * player. She reveals the three goblins at the bridge and keeps the tree spirit, Old Moss, hidden behind the temple.
 * Then the player sees the map, the goblins but not Old Moss, and rolls. {@code tools} as for
 * {@link practicePictures}.
 */
export async function firstGamePictures(tools) {
  const { browser, context, enter, join, putCardAway, show, settle, frameBoard, widenPanel, wanted, picture } = tools;
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const gm = await (await context(browser)).newPage();
  gm.setDefaultTimeout(15_000);
  const campaign = await enter(gm);
  await putCardAway(gm);
  const player = await (await context(browser)).newPage();
  player.setDefaultTimeout(15_000);
  await join(player, campaign, PLAYER);
  await button(gm, `Put away the notice about ${PLAYER}`).click();
  await gm.getByRole('tab', { name: 'River crossing', exact: true }).click();
  await gm.waitForTimeout(1000);
  for (const section of ['Walls', 'Sheet']) {
    if (await button(gm, `${section} section`).count()) await show(gm, section, false);
  }

  // The new PC's form: a name, a sample picture and the player. Before anything is selected: selecting a token
  // closes the form.
  await show(gm, 'PCs/NPCs');
  await button(gm, 'New PC').click();
  const form = gm.locator('app-add-token-panel');
  await form.getByLabel('Name', { exact: true }).fill('Tobin');
  await button(form, 'Library...').click();
  await button(gm, 'Choose Halfling rogue').click();
  await form.getByText('Halfling rogue').first().waitFor();
  await form.getByLabel('Controlled by').selectOption({ label: PLAYER });
  if (wanted('first-game-pc')) {
    // As wide as the guides show it beside its step, so it is sharp there.
    const resizer = await widenPanel(gm, form);
    await settle(gm);
    await picture('first-game-pc', (path) => form.screenshot({ path, ...SHOT }));
    await resizer.dblclick();
  }
  await button(form, 'Add to board').click();
  await button(gm, 'Select Tobin').waitFor();
  // The form stays open for another; closed, as the GM does when done.
  await button(form, 'Cancel').click();

  // The goblins at the bridge shown to the players; Old Moss stays hidden behind the temple.
  for (const goblin of ['Skarg', 'Nib', 'Snik']) {
    await button(gm, `Reveal ${goblin}`).click();
    await button(gm, `Hide ${goblin}`).waitFor();
  }
  await gm.keyboard.press('Escape');
  if (wanted('first-game-board')) {
    // The board and the PCs/NPCs beside it on the right, below the map tabs.
    const at = await frameBoard(gm, RIVER);
    await settle(gm);
    const corner = at({ x: RIVER.x, y: RIVER.y });
    const tabs = await gm.locator('app-map-tabs').boundingBox();
    const top = tabs.y + tabs.height;
    const { width, height } = gm.viewportSize();
    const x = corner.x - 16;
    await picture('first-game-board', (path) =>
      gm.screenshot({ path, clip: { x, y: top, width: width - x, height: height - top }, ...SHOT }),
    );
  }

  if (wanted('first-game-player')) {
    await button(gm, 'Show River crossing to players').click();
    await player.getByRole('tab', { name: 'River crossing', exact: true }).click();
    await player.waitForTimeout(1000);
    // Their PC selected, its row in PCs/NPCs, and a roll in Dice.
    await show(player, 'PCs/NPCs');
    await button(player, 'Select Tobin').click();
    await player.waitForTimeout(500);
    if (await button(player, 'Sheet section').count()) await show(player, 'Sheet', false);
    await frameBoard(player, RIVER);
    const roller = player.locator('form.roller');
    await roller.locator('input.notation-field').fill('d20');
    await button(roller, 'Roll').click();
    await player.locator('app-dice-panel li').filter({ hasText: 'd20' }).first().waitFor();
    await player.waitForTimeout(1500);
    await settle(player);
    await picture('first-game-player', (path) => player.screenshot({ path, ...SHOT }));
  }
}

/** The picture of the People box, taken alone, on a server with the development sign-in (generate.sh people). */
export const PEOPLE_PICTURE = 'people-roles';
/** Its owner and its co-GM, an admin: made-up users of the development sign-in (DevSignInConfiguration). */
const OWNER = 'Ulla';
const CO_GM = 'Ada';

/**
 * Takes the picture of the People box with everybody it tells apart: the owner, who has signed in; another Game Master,
 * an admin; and a guest. {@code tools} as for {@link practicePictures}.
 */
export async function peoplePicture({ browser, context, enter, join, putCardAway, settle, picture }) {
  const signedIn = async (name) => {
    const page = await (await context(browser)).newPage();
    await page.goto('/api/auth/dev');
    await page.getByRole('button', { name, exact: true }).click();
    await page.getByText(`You join as ${name}`).waitFor();
    return page;
  };
  const owner = await signedIn(OWNER);
  const campaign = await enter(owner);
  await putCardAway(owner);
  await join(await signedIn(CO_GM), campaign);
  await join(await (await context(browser)).newPage(), campaign, PLAYER);

  await owner.getByRole('button', { name: 'People', exact: true }).click();
  const box = owner.locator('.people-box');
  await box.getByRole('button', { name: `Make ${CO_GM} a GM` }).click();
  await box.getByRole('button', { name: `Rejoin link for ${PLAYER}` }).waitFor();
  // What the picture is there to tell apart.
  await box.locator('.badge.admin').waitFor();
  await box.locator('.badge.guest').waitFor();
  await owner.waitForTimeout(1000);
  await settle(owner);
  await picture(PEOPLE_PICTURE, (path) => box.screenshot({ path, ...SHOT }));
}
