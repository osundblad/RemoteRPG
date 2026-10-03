import {
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ImportableToken, NewToken, Participant, TokenType } from '../../core/models';

/**
 * Form for adding a token. The game master picks type, owner and picture; a player (when the GM allows it) can
 * only name and color a PC token, which the server assigns to them. The GM can also copy tokens from other maps.
 */
@Component({
  selector: 'app-add-token-panel',
  template: `
    @if (isGm()) {
      <label class="field"
        >Type
        <select (change)="type.set(selectValue($event) === 'NPC' ? 'NPC' : 'PC')">
          <option value="PC">Player character</option>
          <option value="NPC">NPC / monster</option>
        </select>
      </label>
    }
    <label class="field"
      >Name
      <input maxlength="50" [value]="label()" (input)="label.set(inputValue($event))" />
    </label>
    <label class="field"
      >Color
      <input type="color" [value]="color()" (input)="color.set(inputValue($event))" />
    </label>
    @if (isGm()) {
      @if (type() === 'PC') {
        <label class="field"
          >Controlled by
          <select (change)="owner.set(selectValue($event))">
            <option value="" [selected]="ownerChoice() === ''">Nobody (GM only)</option>
            @for (p of players(); track p.id) {
              <option [value]="p.id" [selected]="ownerChoice() === p.id">
                {{ p.displayName }}
              </option>
            }
          </select>
        </label>
      }
      <label class="field"
        >Picture (optional)
        <input
          #picture
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          (change)="image = fileOf($event)"
        />
      </label>
    } @else {
      <p class="hint">The token is yours: only you (and the game master) can move it.</p>
    }
    @if (isGm() && type() === 'NPC') {
      <p class="hint">
        Tip: name an NPC like "Orc [2-5]" to add several at once (Orc 2, Orc 3, Orc 4, Orc 5).
      </p>
    }
    <button type="button" [disabled]="!label().trim()" (click)="submit()">Add to board</button>

    @if (isGm() && importable().length) {
      <fieldset class="import">
        <legend>Copy from other maps</legend>
        @for (t of importable(); track t.id) {
          <label class="field check">
            <input
              type="checkbox"
              [checked]="chosen().has(t.id)"
              (change)="toggle(t.id, checked($event))"
            />
            {{ t.label }} ({{ t.type }}) &mdash; {{ t.mapName }}
          </label>
        }
        <button type="button" [disabled]="!chosen().size" (click)="importChosen()">
          Copy to this map
        </button>
      </fieldset>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    fieldset.import {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      margin: 0.2rem 0 0;
      padding: 0.4rem 0.5rem;
      border: 1px solid #555;
      border-radius: 4px;
    }
  `,
})
export class AddTokenPanel {
  readonly isGm = input.required<boolean>();
  readonly players = input.required<readonly Participant[]>();
  /** Tokens on other maps that are not already on this one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);
  readonly tokenAdded = output<NewToken>();
  /** The ids of the tokens the GM chose to copy onto this map. */
  readonly tokensImported = output<string[]>();

  protected readonly chosen = signal(new Set<string>());

  protected toggle(id: string, on: boolean): void {
    this.chosen.update((set) => {
      const next = new Set(set);
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected importChosen(): void {
    const ids = [...this.chosen()];
    if (ids.length) {
      this.tokensImported.emit(ids);
      this.chosen.set(new Set());
    }
  }

  protected readonly type = signal<TokenType>('PC');
  protected readonly label = signal('');
  protected readonly color = signal('#3b82f6');
  /** null = untouched: default to the first player; '' = the GM explicitly chose "nobody". */
  protected readonly owner = signal<string | null>(null);
  protected readonly ownerChoice = computed(() => this.owner() ?? this.players()[0]?.id ?? '');

  protected image: File | null = null;
  private readonly picture = viewChild<ElementRef<HTMLInputElement>>('picture');

  constructor() {
    // A player cannot choose a type: make sure a leftover GM choice never applies.
    effect(() => {
      if (!this.isGm()) {
        this.type.set('PC');
      }
    });
  }

  protected submit(): void {
    const gm = this.isGm();
    this.tokenAdded.emit({
      type: gm ? this.type() : 'PC',
      label: this.label().trim(),
      color: this.color(),
      ownerParticipantId:
        gm && this.type() === 'PC' && this.ownerChoice() ? this.ownerChoice() : null,
      image: gm ? this.image : null,
    });
    this.label.set('');
    this.image = null;
    const input = this.picture();
    if (input) {
      input.nativeElement.value = '';
    }
  }

  protected inputValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected selectValue(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }

  protected fileOf(event: Event): File | null {
    return (event.target as HTMLInputElement).files?.[0] ?? null;
  }
}
