import { DatePipe, formatDate } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import {
  SIGN_IN_LABELS,
  SignInProvider,
  SignInWay,
  signInWayName,
  signInWayWho,
} from '../../core/models';
import { readJson, writeJson } from '../../core/storage';

/** Kept in this browser: the ids of the ways to sign in its user has said they added themselves. */
export const KNOWN_SIGN_INS_KEY = 'rrpg.knownSignIns';

/** How long after a way to sign in was added the home page tells of it. */
const TOLD_FOR_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Tells a signed-in user that a way to sign in was added to their account lately, so that they learn of one somebody
 * else added: until they say on this browser that it was them. The account's first way is not told of. Whoever adds
 * one is signed in with it from then on, so a browser signed in with it tells of it too, and offers signing in with
 * the first one, with which it can be removed.
 */
@Component({
  selector: 'app-new-sign-ins',
  imports: [DatePipe],
  // The home page's looks for a card, and for one that is there without anything to show
  host: { '[class.card]': 'added().length > 0', '[class.none]': '!added().length' },
  template: `
    <!-- Always there, so that what comes into it is read out; the buttons are outside, to be read only once. -->
    <div class="told" role="status">
      @for (way of added(); track way.id) {
        <p>
          <strong>{{ labels[way.provider] }}</strong>
          @if (who(way); as name) {
            (<bdi class="who">{{ name }}</bdi
            >)
          }
          has been able to sign in to your account since {{ way.addedAt | date: 'yyyy-MM-dd' }}.
        </p>
      }
      @if (added().length) {
        <p>Not you? Remove {{ them() }}.</p>
      }
    </div>
    @if (added().length) {
      <div class="answers">
        @if (signInWith(); as first) {
          <button type="button" class="small" (click)="signIn.emit(first)">
            Sign in with {{ labels[first.provider] }} to remove {{ them() }}
          </button>
        } @else {
          <button type="button" class="small" (click)="show.emit()">Ways to sign in...</button>
        }
        <button
          type="button"
          class="small mine"
          [attr.aria-label]="mine() + ': ' + spoken()"
          (click)="itWasMe()"
        >
          {{ mine() }}
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    p {
      margin: 0 0 var(--space-sm);
      overflow-wrap: anywhere;
    }
    .answers {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
    }
  `,
})
export class NewSignIns {
  /** The user's ways to sign in, the oldest first; none while they are not known. */
  readonly ways = input.required<readonly SignInWay[]>();
  /** The ways to sign in the server offers. */
  readonly offered = input<readonly SignInProvider[]>([]);

  /** To see them all, and remove one. */
  readonly show = output<void>();
  /** To sign in with this one first. */
  readonly signIn = output<SignInWay>();
  /** The user has said they were theirs, so nothing is told here any more. */
  readonly answered = output<void>();

  protected readonly labels = SIGN_IN_LABELS;
  protected readonly who = signInWayWho;
  private readonly known = signal<readonly string[]>(readJson(KNOWN_SIGN_INS_KEY, isIds, []));

  /** Those told of: added lately, and not said to be the user's own. */
  protected readonly added = computed(() =>
    this.ways()
      .slice(1)
      .filter(
        (way) =>
          Date.parse(way.addedAt) > Date.now() - TOLD_FOR_MS && !this.known().includes(way.id),
      ),
  );

  /** The one to sign in with before those told of can be removed: the first, when this browser's cannot do it. */
  protected readonly signInWith = computed(() => {
    const first = this.ways()[0];
    return this.added().some((way) => way.removal !== 'ALLOWED' || way.current) &&
      !first.current &&
      this.offered().includes(first.provider)
      ? first
      : null;
  });

  protected readonly them = computed(() => (this.added().length === 1 ? 'it' : 'them'));
  protected readonly mine = computed(() =>
    this.added().length === 1 ? 'It was me' : 'They were me',
  );
  protected readonly spoken = computed(() =>
    this.added()
      .map(
        (way) => `${signInWayName(way)}, added ${formatDate(way.addedAt, 'yyyy-MM-dd', 'en-US')}`,
      )
      .join(', '),
  );

  protected itWasMe(): void {
    const known = [...this.known(), ...this.added().map((way) => way.id)];
    writeJson(KNOWN_SIGN_INS_KEY, known);
    this.known.set(known);
    this.answered.emit();
  }
}

function isIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string');
}
