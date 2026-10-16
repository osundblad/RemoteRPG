import {TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {describe, expect, it} from 'vitest';
import {BoardToolbar} from './board-toolbar';
import {ColorPalette} from './color-palette';

describe('BoardToolbar', () => {
  function create(
    isGm: boolean,
    fogEnabled: boolean,
    drawings: { all: boolean; players: boolean } = {all: false, players: false},
    canDraw = true,
  ) {
    const fixture = TestBed.createComponent(BoardToolbar);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('fogEnabled', fogEnabled);
    fixture.componentRef.setInput('canDraw', canDraw);
    fixture.componentRef.setInput('hasDrawings', drawings.all);
    fixture.componentRef.setInput('hasPlayerDrawings', drawings.players);
    fixture.detectChanges();
    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    return {fixture, buttons: buttons as HTMLButtonElement[]};
  }

  const labelled = (buttons: HTMLButtonElement[], text: string) =>
    buttons.find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === text);

  it('puts the recalculate button right below Move, and only for the GM', () => {
    const {buttons} = create(true, true);
    expect(buttons[0].textContent).toContain('Move');
    // Move and its Fit-view icon share the first row; Update FoW follows.
    expect(buttons[1].getAttribute('aria-label')).toBe('Fit view');
    expect(buttons[2].getAttribute('aria-label')).toBe('Update FoW');
    expect(
      create(false, true).buttons.some((b) => b.getAttribute('aria-label') === 'Update FoW'),
    ).toBe(false);
  });

  it('is disabled without fog of war and asks for a recalculation when pressed', () => {
    expect(labelled(create(true, false).buttons, 'Update FoW')?.disabled).toBe(true);

    const {fixture, buttons} = create(true, true);
    let requests = 0;
    fixture.componentInstance.recalculateFog.subscribe(() => requests++);
    labelled(buttons, 'Update FoW')!.click();
    expect(requests).toBe(1);
  });

  it('offers Reset FoW next to Update FoW, disabled without fog, and asks to reset when pressed', () => {
    const {buttons} = create(true, true);
    // Move, Fit view, Update FoW, then Reset FoW.
    expect(buttons[3].getAttribute('aria-label')).toBe('Reset FoW');
    expect(labelled(create(true, false).buttons, 'Reset FoW')?.disabled).toBe(true);
    expect(
      create(false, true).buttons.some((b) => b.getAttribute('aria-label') === 'Reset FoW'),
    ).toBe(false);

    const {fixture, buttons: on} = create(true, true);
    let resets = 0;
    fixture.componentInstance.resetExploration.subscribe(() => resets++);
    labelled(on, 'Reset FoW')!.click();
    expect(resets).toBe(1);
  });

  it('keeps the drawing tools in a fold and offers walls, doors and secret doors', () => {
    const {fixture} = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    const headings = [...root.querySelectorAll('summary')].map((s) => s.textContent?.trim());
    expect(headings).toEqual(['Draw', 'Walls', 'Notes']);

    const drawing = root.querySelectorAll('details')[0];
    const labels = [...drawing.querySelectorAll('button')].map(
      (b) => b.getAttribute('aria-label') ?? b.textContent?.trim(),
    );
    expect(labels.slice(0, 4)).toEqual(['Draw', 'Line', 'Grid line', 'Erase drawings']);
    expect(labels).toContain('Clear player drawings');
    expect(labels).toContain('Clear all drawings');

    const secret = [...root.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Secret door',
    ) as HTMLButtonElement;
    secret.click();
    expect(fixture.componentInstance.tool()).toBe('secret');

    const walls = root.querySelectorAll('details')[1];
    const wallEraser = [...walls.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Erase walls',
    ) as HTMLButtonElement;
    wallEraser.click();
    expect(fixture.componentInstance.tool()).toBe('wall-eraser');

    const addNote = [...root.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Add note',
    ) as HTMLButtonElement;
    addNote.click();
    expect(fixture.componentInstance.tool()).toBe('note');
  });

  it('lets players draw, erase and clear player drawings, but nothing else', () => {
    const {fixture, buttons} = create(false, false);
    const root = fixture.nativeElement as HTMLElement;

    expect([...root.querySelectorAll('summary')].map((s) => s.textContent?.trim())).toEqual([
      'Draw',
    ]);
    const labels = buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(labels).toContain('Move');
    expect(labels).toContain('Draw');
    expect(labels).toContain('Erase drawings');
    expect(labels).toContain('Clear player drawings');
    expect(labels).toContain('Fit view');
  });

  it('greys out the clear buttons when there is nothing they could clear', () => {
    const none = create(true, false, {all: false, players: false}).buttons;
    expect(labelled(none, 'Clear player drawings')?.disabled).toBe(true);
    expect(labelled(none, 'Clear all drawings')?.disabled).toBe(true);

    // Only GM drawings: the player button has nothing to do, the GM button does.
    const gmOnly = create(true, false, {all: true, players: false}).buttons;
    expect(labelled(gmOnly, 'Clear player drawings')?.disabled).toBe(true);
    expect(labelled(gmOnly, 'Clear all drawings')?.disabled).toBe(false);

    const mixed = create(true, false, {all: true, players: true}).buttons;
    expect(labelled(mixed, 'Clear player drawings')?.disabled).toBe(false);
    expect(labelled(mixed, 'Clear all drawings')?.disabled).toBe(false);

    expect(
      labelled(create(false, false, {all: true, players: false}).buttons, 'Clear player drawings')
        ?.disabled,
    ).toBe(true);
  });

  it('asks for the two kinds of clearing separately', () => {
    const {fixture, buttons} = create(true, false, {all: true, players: true});
    const asked: string[] = [];
    fixture.componentInstance.clearPlayerDrawings.subscribe(() => asked.push('players'));
    fixture.componentInstance.clearAllDrawings.subscribe(() => asked.push('all'));

    labelled(buttons, 'Clear player drawings')!.click();
    labelled(buttons, 'Clear all drawings')!.click();

    expect(asked).toEqual(['players', 'all']);
  });

  /** The swatches of the Draw section (the GM also has a wall palette further down). */
  const swatches = (root: HTMLElement) =>
    [...root.querySelectorAll('details')[0].querySelectorAll('button.swatch')] as HTMLButtonElement[];

  /** The draw palette, whose recently used colors the tests feed directly. */
  const drawPalette = (fixture: ReturnType<typeof create>['fixture']) =>
    fixture.debugElement.queryAll(By.directive(ColorPalette))[0].componentInstance as ColorPalette;

  it('offers five preset colors on the first palette row and sets the color when one is clicked', () => {
    const {fixture} = create(true, true);
    const root = fixture.nativeElement as HTMLElement;

    const preset = swatches(root)
      .slice(0, 5)
      .map((b) => b.getAttribute('aria-label'));
    expect(preset).toEqual([
      'Use color #000000',
      'Use color #ffffff',
      'Use color #ff0000',
      'Use color #008000',
      'Use color #0000ff',
    ]);

    swatches(root)[2].click();
    expect(fixture.componentInstance.penColor()).toBe('#ff0000');
  });

  it('uses the configured maximum pencil width', () => {
    const {fixture} = create(true, true);
    fixture.componentRef.setInput('maxPenWidth', 100);
    fixture.detectChanges();

    const width = (fixture.nativeElement as HTMLElement).querySelector(
      'input[type=range]',
    ) as HTMLInputElement;
    expect(width.max).toBe('100');
  });

  it('remembers the last five used colors on the second palette row, newest first', () => {
    const {fixture} = create(true, true);
    const root = fixture.nativeElement as HTMLElement;

    // Six different colors picked; only the five most recent are kept.
    for (const c of ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666']) {
      drawPalette(fixture)['recordColor'](c);
    }
    fixture.detectChanges();

    const recent = swatches(root)
      .slice(5)
      .map((b) => b.getAttribute('title'));
    expect(recent).toEqual(['#666666', '#555555', '#444444', '#333333', '#222222']);

    // Re-using a color moves it to the front without duplicating it.
    drawPalette(fixture)['recordColor']('#333333');
    fixture.detectChanges();
    const reordered = swatches(root)
      .slice(5)
      .map((b) => b.getAttribute('title'));
    expect(reordered).toEqual(['#333333', '#666666', '#555555', '#444444', '#222222']);
  });

  it('seeds the second palette row with the starting color', () => {
    const {fixture} = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    // Five preset buttons plus the one starting color; four slots stay empty.
    expect(swatches(root)).toHaveLength(6);
    expect(root.querySelectorAll('details')[0].querySelectorAll('.swatch.empty')).toHaveLength(4);
    const recent = swatches(root)
      .slice(5)
      .map((b) => b.getAttribute('title'));
    expect(recent).toEqual(['#ff3b30']);
  });

  it('never keeps a preset color in the recent row', () => {
    const {fixture} = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    drawPalette(fixture)['recordColor']('#FF0000'); // a preset, in any case
    fixture.detectChanges();
    const recent = swatches(root)
      .slice(5)
      .map((b) => b.getAttribute('title'));
    // Still only the (non-preset) starting color; the preset was ignored.
    expect(recent).toEqual(['#ff3b30']);
  });

  it('offers the GM a wall palette, defaulting to the first wall color', () => {
    const {fixture} = create(true, true);
    const walls = (fixture.nativeElement as HTMLElement).querySelectorAll('details')[1];
    const wallSwatches = [...walls.querySelectorAll('button.swatch')] as HTMLButtonElement[];

    expect(wallSwatches.map((b) => b.getAttribute('title'))).toEqual([
      '#000000',
      '#8b8680',
      '#c19a49',
      '#6b4f2a',
      '#4a4f55',
    ]);
    expect(fixture.componentInstance.wallColor()).toBe('#000000');

    wallSwatches[3].click();
    expect(fixture.componentInstance.wallColor()).toBe('#6b4f2a');
    expect(fixture.componentInstance.penColor()).toBe('#ff3b30'); // the drawing color is separate
  });

  it('takes the freehand tool when a drawing color is picked and no draw tool was used yet', () => {
    const {fixture} = create(true, true);
    swatches(fixture.nativeElement)[2].click();
    expect(fixture.componentInstance.tool()).toBe('pen');
  });

  it('takes the last used draw tool when a drawing color is picked, also from the eraser', () => {
    const {fixture, buttons} = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    labelled(buttons, 'Grid line')!.click();
    fixture.detectChanges();
    labelled(buttons, 'Erase drawings')!.click();
    fixture.detectChanges();

    swatches(root)[1].click();
    expect(fixture.componentInstance.tool()).toBe('grid-line');

    // A draw tool already in hand is kept.
    labelled(buttons, 'Line')!.click();
    fixture.detectChanges();
    swatches(root)[0].click();
    expect(fixture.componentInstance.tool()).toBe('line');
  });

  it('takes the last used wall tool when a wall color is picked', () => {
    const {fixture, buttons} = create(true, true);
    const wallSwatches = () =>
      [
        ...(fixture.nativeElement as HTMLElement)
          .querySelectorAll('details')[1]
          .querySelectorAll('button.swatch'),
      ] as HTMLButtonElement[];

    wallSwatches()[1].click();
    expect(fixture.componentInstance.tool()).toBe('wall');

    labelled(buttons, 'Door')!.click();
    fixture.detectChanges();
    labelled(buttons, 'Erase walls')!.click();
    fixture.detectChanges();
    wallSwatches()[2].click();
    expect(fixture.componentInstance.tool()).toBe('door');
  });

  it('shows players no GM controls', () => {
    const {fixture} = create(false, false);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('details')).toHaveLength(1);
  });

  it('hides the drawing tools from players until the GM allows drawing', () => {
    const noDrawing = create(false, false, {all: false, players: false}, false);
    expect(noDrawing.fixture.nativeElement.querySelectorAll('details')).toHaveLength(0);
    expect(
      noDrawing.buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim()),
    ).toEqual(['Move', 'Fit view']);

    // Move, Fit view, Draw, Line, Grid line, Erase, five preset swatches, the seeded starting-color swatch and Clear
    // player drawings.
    expect(create(false, false, {all: false, players: false}, true).buttons).toHaveLength(13);
  });
});
