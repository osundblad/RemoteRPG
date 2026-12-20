import { Component, computed, inject } from '@angular/core';
import { DEFAULT_WALL_WIDTHS } from '../board/pixi/wall-shapes';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { numberOf } from '../ui/dom-events';
import { InfoTip } from '../ui/info-tip';

/** A medium or thick wall's thickness, as the campaign's settings hold it. */
type WallKey = 'mediumWallThickness' | 'thickWallThickness';

/**
 * GM, on the Campaign page: how thick the campaign draws doors and medium and thick walls, for everybody in it (thin
 * walls are 5 pixels). Each slider is saved as it moves, sending only its own setting.
 */
@Component({
  selector: 'app-campaign-walls-editor',
  imports: [InfoTip],
  template: `
    <label class="setting-row">
      <span
        >Door thickness
        <app-info-tip
          tipId="door-thickness-info"
          label="About door thickness"
          text="How thick doors are drawn on the board, for everyone."
      /></span>
      <span
        ><input
          type="range"
          [min]="minDoorThickness"
          [max]="maxDoorThickness"
          step="1"
          aria-describedby="door-thickness-info"
          [disabled]="!store.board()"
          [value]="doorThickness()"
          (input)="setDoorThickness(numberOf($event))"
        />
        {{ doorThickness() }} px</span
      >
    </label>
    @for (wall of wallWidths(); track wall.key) {
      <label class="setting-row">
        <span
          >{{ wall.label }}
          <app-info-tip
            [tipId]="wall.key + '-info'"
            [label]="'About ' + wall.label.toLowerCase()"
            [text]="wall.info"
        /></span>
        <span
          ><input
            type="range"
            [min]="minWallThickness"
            [max]="maxWallThickness"
            step="1"
            [attr.aria-describedby]="wall.key + '-info'"
            [disabled]="!store.board()"
            [value]="wall.pixels"
            (input)="setWallThickness(wall.key, numberOf($event))"
          />
          {{ wall.pixels }} px</span
        >
      </label>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      max-width: 32rem;
    }
    .setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-lg);
    }
    /* The slider and its value side by side. */
    .setting-row > span:last-child {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      white-space: nowrap;
    }
  `,
})
export class CampaignWallsEditor {
  protected readonly store = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  protected readonly numberOf = numberOf;

  /** The server accepts a door thickness in this range (world pixels). */
  protected readonly minDoorThickness = 4;
  protected readonly maxDoorThickness = 40;
  protected readonly doorThickness = computed(
    () => this.store.board()?.settings.doorThickness ?? 16,
  );

  /** The server accepts a medium or thick wall thickness in this range (world pixels); thin walls are 5. */
  protected readonly minWallThickness = 6;
  protected readonly maxWallThickness = 80;
  /** How thick the campaign draws medium and thick walls (thin ones are 5 pixels). */
  protected readonly wallWidths = computed(() => {
    const settings = this.store.board()?.settings;
    return [
      {
        key: 'mediumWallThickness' as const,
        label: 'Medium wall thickness',
        info: 'How thick walls drawn as medium are drawn on the board, for everyone. Thin walls are 5 pixels.',
        pixels: settings?.mediumWallThickness ?? DEFAULT_WALL_WIDTHS.medium,
      },
      {
        key: 'thickWallThickness' as const,
        label: 'Thick wall thickness',
        info: 'How thick walls drawn as thick are drawn on the board, for everyone. Thin walls are 5 pixels.',
        pixels: settings?.thickWallThickness ?? DEFAULT_WALL_WIDTHS.thick,
      },
    ];
  });

  /** Sets the new door thickness for the campaign; the other rules stay as they are. */
  protected setDoorThickness(doorThickness: number): void {
    this.campaignCommands.updateSettings({ doorThickness });
  }

  /** Sets how thick medium or thick walls are drawn for the campaign; the other rules stay as they are. */
  protected setWallThickness(key: WallKey, pixels: number): void {
    this.campaignCommands.updateSettings({ [key]: pixels });
  }
}
