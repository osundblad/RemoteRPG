import { Component, computed, inject } from '@angular/core';
import { distancesOf } from '../board/distances';
import { SquareScaleFields } from '../board/square-scale-fields';
import { squareProblem } from '../core/distances-file';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { CONE_ANGLES, Cones, Diagonals, Distances, SquareScale } from '../core/models';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { CampaignDraft } from './campaign-draft';

/** How diagonal steps may count, as the Distances section offers them. */
export const DIAGONAL_CHOICES: readonly SegmentOption<Diagonals>[] = [
  {
    value: 'EACH_COUNTS_ONE',
    label: 'Diagonals 1,1,1 ...: each counts 1',
    text: '1,1,1 ...',
    title: 'Each diagonal step counts as one square, as most grid games count (D&D 5e, Dragonbane)',
  },
  {
    value: 'ALTERNATE',
    label: 'Diagonals 1,2,1 ...: alternate',
    text: '1,2,1 ...',
    title: 'Every other diagonal step counts as two squares (D&D 3.5, Pathfinder)',
  },
  {
    value: 'TRUE_DISTANCE',
    label: 'Diagonals exact: true distance',
    text: 'exact',
    title: 'As far as it really is: a diagonal step is about 1.4 squares',
  },
];

/** What hovering a cone's angle adds, for the angles that some game uses. */
const CONE_TITLES: Partial<Record<Cones, string>> = {
  DEGREES_53: 'As wide as it is long (D&D 5e)',
  DEGREES_60: '60° wide at the tip: fits hex maps best',
  DEGREES_90: 'A quarter of a circle (D&D 3.5, Pathfinder)',
};

/** How wide a cone template may be, as the Distances section offers them: narrowest first. */
export const CONE_CHOICES: readonly SegmentOption<Cones>[] = (
  Object.entries(CONE_ANGLES) as [Cones, number][]
).map(([value, degrees]) => ({
  value,
  label: `Cones of ${degrees}°`,
  text: `${degrees}°`,
  title: CONE_TITLES[value] ?? `${degrees}° wide at the tip`,
}));

/** What a saved draft sends: the unit trimmed. */
function cleaned(distances: Distances): Distances {
  return { ...distances, square: { ...distances.square, unit: distances.square.unit.trim() } };
}

/**
 * The campaign's distances, as the ruler, a dragged token and the area templates show them: how long a square is ("1
 * square = 1.5 m"), how diagonal steps count, and how wide a cone is. A map of another scale has its own square in the
 * Map panel. Edited as a draft and saved for the whole campaign.
 */
@Component({
  selector: 'app-campaign-distances-editor',
  imports: [SaveBar, SegmentedControl, SquareScaleFields],
  template: `
    <p class="hint">
      What the ruler and a dragged PC or NPC show: "35 ft · 7 squares". Leave the unit empty to
      count squares only. A map of another scale, a land or a ship's deck, can have its own square
      in the Map panel. The vision and light fields show the length beside their squares.
    </p>
    @let distances = draft();
    <app-square-scale-fields
      label="Campaign square"
      [scale]="distances.square"
      (edited)="setSquare($event)"
    />
    <div class="diagonals">
      <span id="diagonals-label">Diagonals</span>
      <app-segmented-control
        label="Diagonals"
        [options]="diagonalChoices"
        [value]="distances.diagonals"
        (picked)="update({ diagonals: $event })"
      />
      <span class="hint">
        On hex maps there are no diagonal steps; there this rule counts only heights.
      </span>
    </div>
    <div class="diagonals">
      <span id="cones-label">Cones</span>
      <app-segmented-control
        label="Cones"
        [options]="coneChoices"
        [value]="distances.cones"
        (picked)="update({ cones: $event })"
      />
      <span class="hint">60° fits hex maps best.</span>
      @if (distances.diagonals === 'ALTERNATE' && distances.cones === 'DEGREES_53') {
        <span class="hint pairing">1,2,1 ... diagonals usually go with 90° cones.</span>
      }
    </div>
    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }

    .hint {
      margin: 0;
    }

    .diagonals {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      flex-wrap: wrap;
    }

    /*
     * Both rows equally wide, narrower in a narrow window: on its own a control is only as wide as its first choice's
     * words times its choices, which leaves no room for longer words further on.
     */
    app-segmented-control {
      flex: 0 1 18rem;
    }
  `,
})
export class CampaignDistancesEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly diagonalChoices = DIAGONAL_CHOICES;
  protected readonly coneChoices = CONE_CHOICES;

  private readonly distances = new CampaignDraft<Distances>(() =>
    distancesOf(this.board.board()?.settings.distances),
  );
  /** What is being edited; starts again from the saved distances whenever those change. */
  protected readonly draft = this.distances.draft;
  protected readonly dirty = this.distances.dirty;
  protected readonly saveRun = new SaveRun();

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => squareProblem(this.draft().square));

  protected update(change: Partial<Distances>): void {
    this.draft.update((distances) => ({ ...distances, ...change }));
    this.saveRun.error.set(null);
  }

  protected setSquare(square: SquareScale): void {
    this.update({ square });
  }

  protected revert(): void {
    this.distances.revert();
    this.saveRun.error.set(null);
  }

  protected async save(): Promise<void> {
    await this.saveRun.run(
      () => this.campaignCommands.saveDistances(cleaned(this.draft())),
      'Could not save the distances.',
    );
  }
}
