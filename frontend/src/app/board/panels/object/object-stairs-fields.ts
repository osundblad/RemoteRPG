import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { MapObject, Stairs, StairsGoing } from '../../../core/models';
import {
  MAX_STAIRS_TAG,
  STAIRS_WAYS,
  stairsKey,
  stairsName,
  tagOf,
  wayWord,
  withTag,
} from '../../stairs-ways';

/** What the fields say of a way with a tag: the stairs it leads to, or why it leads nowhere. */
interface Match {
  way: StairsGoing;
  text: string;
  to: MapObject | null;
}

/**
 * The tags of an object as stairs, one for each way, where each leads, and why a tag cannot be used. A tag is reported
 * when its field is left; one that two others on the map share already is not, and the field gets the old one back.
 */
@Component({
  selector: 'app-object-stairs-fields',
  template: `
    <fieldset class="stairs">
      <legend>Stairs</legend>
      <div class="tags">
        @for (way of ways; track way) {
          <label class="field"
            >{{ way === 'UP' ? 'Up tag' : 'Down tag' }}
            <input
              [attr.name]="way === 'UP' ? 'upTag' : 'downTag'"
              autocomplete="off"
              [attr.maxlength]="maxLength"
              [value]="tag(way)"
              (change)="changed(way, $event)"
            />
          </label>
        }
      </div>
      <p class="hint">Two stairs on this map with the same tag lead to each other.</p>
      @if (problem(); as why) {
        <p class="error" role="alert">{{ why }}</p>
      }
      @for (match of matches(); track match.way) {
        <p class="match">
          {{ match.text }}
          @if (match.to; as other) {
            <button type="button" class="small" (click)="shown.emit(other)">Show</button>
          }
        </p>
      }
      @if (edited() && object().imageId) {
        <p class="hint">A letter drawn in the picture stays as it is.</p>
      }
    </fieldset>
  `,
  styles: `
    .stairs {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .tags {
      display: flex;
      gap: var(--space-sm);
    }
    .tags .field {
      flex: 1;
      min-width: 0;
    }
    p {
      margin: 0;
    }
    .match {
      font-size: var(--text-sm);
    }
    .error {
      color: var(--error);
      font-size: var(--text-sm);
    }
  `,
})
export class ObjectStairsFields {
  readonly object = input.required<MapObject>();
  /** Every object of the map. */
  readonly objects = input.required<readonly MapObject[]>();
  readonly stairsChange = output<Stairs>();
  /** Show, beside the stairs that the object leads to. */
  readonly shown = output<MapObject>();

  protected readonly ways = STAIRS_WAYS;
  protected readonly maxLength = MAX_STAIRS_TAG;

  private readonly id = computed(() => this.object().id);
  /** Why the tag typed last was not taken; forgotten with the object. */
  protected readonly problem = linkedSignal<string, string | null>({
    source: this.id,
    computation: () => null,
  });
  protected readonly edited = linkedSignal<string, boolean>({
    source: this.id,
    computation: () => false,
  });

  protected tag(way: StairsGoing): string {
    return tagOf(this.object(), way) ?? '';
  }

  protected readonly matches = computed<Match[]>(() =>
    STAIRS_WAYS.flatMap((way) => {
      const tag = this.tag(way);
      if (!tag) {
        return [];
      }
      const other = withTag(this.objects(), tag, this.object().id) ?? null;
      const theirs = other && tagOf(other, way);
      const sameWay = !!theirs && stairsKey(theirs) === stairsKey(tag);
      const text = !other
        ? `No other stairs on this map have tag ${tag}.`
        : sameWay
          ? `Leads to ${stairsName(other)}. Both stairs with tag ${tag} go ${wayWord(way)}.`
          : `Leads to ${stairsName(other)}.`;
      return [{ way, text, to: other }];
    }),
  );

  protected changed(way: StairsGoing, event: Event): void {
    const field = event.target as HTMLInputElement;
    const tag = field.value.trim();
    const before = this.tag(way);
    field.value = tag;
    if (tag === before) {
      this.problem.set(null);
      return;
    }
    const why = tag ? this.refusal(way, tag) : null;
    this.problem.set(why);
    if (why) {
      field.value = before;
      return;
    }
    this.edited.set(true);
    const other = way === 'UP' ? this.tag('DOWN') : this.tag('UP');
    const [up, down] = way === 'UP' ? [tag, other] : [other, tag];
    const stairs = this.object().stairs;
    this.stairsChange.emit({
      ...(up ? { up: { ...stairs?.up, tag: up } } : {}),
      ...(down ? { down: { ...stairs?.down, tag: down } } : {}),
    });
  }

  /** Why the server would refuse the tag; null when it would not. */
  private refusal(way: StairsGoing, tag: string): string | null {
    if (stairsKey(this.tag(way === 'UP' ? 'DOWN' : 'UP')) === stairsKey(tag)) {
      return 'Up and down need different tags.';
    }
    const key = stairsKey(tag);
    const having = this.objects().filter(
      (o) =>
        o.id !== this.object().id && STAIRS_WAYS.some((w) => stairsKey(tagOf(o, w) ?? '') === key),
    );
    return having.length > 1
      ? `Tag ${tag} already joins ${stairsName(having[0])} and ${stairsName(having[1])}. Use another tag.`
      : null;
  }
}
