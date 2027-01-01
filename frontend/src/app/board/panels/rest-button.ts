import { Component, computed, inject, input } from '@angular/core';
import { errorText } from '../../core/api-error';
import { SheetCommands } from '../../core/commands/sheet-commands';
import { dayTimeText, durationText, restSeconds } from '../../core/game-time';
import { GameTime, Resource, Rest } from '../../core/models';
import { Menu, MenuItem } from '../../ui/menu';
import { NoticeService } from '../../ui/notices';

/** A rest as Rest offers it: what it brings back and how long it takes, or why it does nothing. */
export interface OfferedRest {
  rest: Rest;
  /**
   * The resources it brings back, "heals fully", and how long it takes while the time is kept, e.g. "Magic points,
   * Spell slots · heals fully · 8 hours".
   */
  fills: string;
  /** How long it takes, in seconds of in-game time; 0 while the time is not kept, or it has no length. */
  seconds: number;
  /** Why it can't be given, or null. */
  problem: string | null;
}

/**
 * The campaign's rests as Rest offers them: each brings back the resources that come back with it or with a rest
 * before it in the list, and heals fully when one of those heals; while the time is kept, a rest with a length moves it
 * on, which is enough for it to be given.
 */
export function offeredRests(
  rests: readonly Rest[],
  resources: readonly Resource[],
  time: GameTime | null = null,
): OfferedRest[] {
  return rests.map((rest, index) => {
    const covered = rests.slice(0, index + 1);
    const names = new Set(covered.map((r) => r.name.trim().toLowerCase()));
    const back = resources.filter((r) => r.rest !== null && names.has(r.rest.trim().toLowerCase()));
    const heals = covered.some((r) => r.heals);
    const seconds = restSeconds(time, rest.name);
    const fills = [
      back.map((r) => r.name).join(', '),
      heals ? 'heals fully' : '',
      seconds ? durationText(seconds) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      rest,
      fills,
      seconds,
      problem: fills ? null : `${rest.name} brings nothing back: no resource comes back with it`,
    };
  });
}

/**
 * The GM's Rest in the turn bar: gives the PCs on the shown map one of the campaign's rests, which fills (or empties)
 * the resources that come back with it and may heal them fully. One rest is a plain button named as the campaign names
 * it; several are a menu, which names the PCs it is for and what each rest brings back. A notice tells what was done,
 * with Undo. While the GM keeps the in-game time, a rest with a length moves it on, and tells how long it takes; without
 * PCs on the map the button is off and says why, unless a rest moves the time on (the longest is offered).
 */
@Component({
  selector: 'app-rest-button',
  imports: [Menu, MenuItem],
  template: `
    @let offered = offers();
    @if (offered.length === 1 || !pcs().length) {
      @let only = offered.length === 1 ? offered[0] : timed();
      <button
        type="button"
        class="small"
        [disabled]="!only || (!pcs().length && !only.seconds) || !!only.problem"
        [title]="singleTitle()"
        (click)="only && rest(only.rest)"
      >
        {{ only ? only.rest.name : 'Rest' }}
      </button>
    } @else {
      <app-menu
        label="Rest"
        [title]="
          partyName() ? 'Give ' + partyName() + ' a rest' : 'Give the PCs on this map a rest'
        "
      >
        <p class="menu-heading">For {{ pcs().join(', ') }}</p>
        @for (o of offered; track $index) {
          <button
            appMenuItem
            class="rest-item"
            [disabled]="!!o.problem"
            [attr.title]="o.problem"
            (click)="rest(o.rest)"
          >
            <span class="rest-name">{{ o.rest.name }}</span>
            <span class="fills">{{ o.fills || 'Nothing' }}</span>
          </button>
        }
      </app-menu>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    /* A long list of what a rest brings back wraps, rather than stretching the menu across the board. */
    .rest-item {
      flex-direction: column;
      align-items: flex-start;
      gap: 0;
      max-width: 22rem;
      white-space: normal;
    }
    .fills {
      color: var(--muted);
      font-size: var(--text-xs);
      white-space: normal;
    }
  `,
})
export class RestButton {
  readonly rests = input.required<readonly Rest[]>();
  readonly resources = input.required<readonly Resource[]>();
  /** The names of the PCs on the shown map, each character once; of everybody in the party that rests. */
  readonly pcs = input.required<readonly string[]>();
  readonly mapId = input.required<string>();
  /** The party of a travel map that rests; null on other maps, where all PCs there do. */
  readonly partyId = input<string | null>(null);
  readonly partyName = input<string | null>(null);
  /** The campaign's in-game time: while it is kept, a rest with a length moves it on. */
  readonly time = input<GameTime | null>(null);

  private readonly sheetCommands = inject(SheetCommands);
  private readonly notices = inject(NoticeService);

  protected readonly offers = computed(() =>
    offeredRests(this.rests(), this.resources(), this.time()),
  );
  /** Without PCs on the map: the longest rest that moves the time on, which can still be given. */
  protected readonly timed = computed(
    () =>
      this.offers()
        .filter((o) => o.seconds > 0 && !o.problem)
        .sort((a, b) => b.seconds - a.seconds)[0] ?? null,
  );

  /** The tooltip of the plain button: whom the rest is for and what it brings back, or why it is off. */
  protected readonly singleTitle = computed(() => {
    const pcs = this.pcs();
    const timed = this.timed();
    if (!pcs.length) {
      const party = this.partyName();
      const nobody = party
        ? `nobody is in ${party} to rest`
        : 'there are no PCs on this map to rest';
      return timed
        ? `${timed.rest.name}: the time moves on ${durationText(timed.seconds)}; ${nobody}`
        : nobody[0].toUpperCase() + nobody.slice(1);
    }
    const only = this.offers()[0];
    return only.problem ?? `${only.rest.name} for ${pcs.join(', ')}: ${only.fills}`;
  });

  protected async rest(rest: Rest): Promise<void> {
    try {
      const done = await this.sheetCommands.rest(rest.name, this.mapId(), this.partyId());
      const who = done.names.length ? `: ${done.names.join(', ')}` : '';
      const when = done.to != null ? ` · ${dayTimeText(done.to)}` : '';
      this.notices.info(`${done.rest}${who}${when}`, {
        label: 'Undo',
        run: () => void this.undo(done.undoId, done.rest),
      });
    } catch (e) {
      this.notices.error(errorText(e, `Could not give ${rest.name}.`));
    }
  }

  private async undo(undoId: string, rest: string): Promise<void> {
    try {
      await this.sheetCommands.undoRest(undoId);
    } catch (e) {
      this.notices.error(errorText(e, `Could not take ${rest} back.`));
    }
  }
}
