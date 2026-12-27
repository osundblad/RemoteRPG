import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../../core/admin-api.service';
import { apiError, errorText, leavesOpen, uncertain } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { BUILT_IN_LIMITS, LimitsService } from '../../core/limits';
import { AdminLimit } from '../../core/models';
import { ConfirmService } from '../../ui/confirm';
import { CopyButton } from '../../ui/copy-button';
import { Icon } from '../../ui/icon';
import { mediaMatches } from '../../ui/media-matches';
import { NoticeService } from '../../ui/notices';
import { PageHeader } from '../../ui/page-header';
import { SaveBar } from '../../ui/save-bar';
import { SaveRun } from '../../ui/save-run';
import { SearchField } from '../../ui/search-field';
import { UnsavedDrafts } from '../../ui/unsaved-drafts';
import { foldedSections, rememberFolded } from '../../board/panels/sheet-section';
import { refusalOf } from './limit-refusals';
import { LIMIT_GROUPS, LIMIT_TEXTS, LimitKey, limitFound, unitOf, WITHIN } from './limit-texts';

const MEGABYTE = 1024 * 1024;

/** Where this browser remembers the groups folded away: a JSON list of their names. */
export const LIMIT_FOLDS_KEY = 'rrpg.limits.foldedGroups';

/** A new value below this part of the one in force is asked about once more: it may be a digit left out. */
const DRASTIC = 0.1;

/** A limit as the page shows it, its numbers in the unit they are told in (megabytes for a file's size). */
interface Row {
  readonly key: LimitKey;
  readonly name: string;
  readonly about: string | undefined;
  readonly unit: string;
  readonly current: number;
  readonly byDefault: number;
  readonly min: number;
  readonly max: number;
  /** What stands in its field. */
  readonly text: string;
  /** The number in the field; null when it is none. */
  readonly value: number | null;
  readonly edited: boolean;
  /** Why the field's value cannot be saved, or null. */
  readonly problem: string | null;
  /** What people will be told when they reach it, for a new value that can be saved; null otherwise. */
  readonly refusal: string | null;
  /** The limit that keeps this one from mattering above its own value, said in words; null when none does. */
  readonly within: string | null;
}

/**
 * The server's limits (see {@link LimitsService}), for admins to see and superadmins to change: each with its default
 * and what it can be set to. What is typed is a draft saved as a whole. The value a field showed goes along, so that
 * nothing somebody else changed meanwhile is changed back unseen, by Undo neither.
 */
@Component({
  selector: 'app-limits-page',
  imports: [CopyButton, DecimalPipe, Icon, PageHeader, SaveBar, SearchField],
  providers: [UnsavedDrafts],
  template: `
    <main class="page">
      <app-page-header heading="Limits" [subtitle]="narrow() ? undefined : subtitle">
        <app-icon pageHeaderTitle class="limits-icon" name="limits" [size]="32" />
        <button type="button" (click)="router.navigate(['/admin/users'])">Users</button>
        @if (!narrow()) {
          <button type="button" (click)="router.navigate(['/admin'])">All campaigns</button>
        }
      </app-page-header>

      <p class="hint">
        A lower limit applies at once to what people add or write. Nothing is deleted: what is
        already over it stays and can be changed, but not grow (the tables of a campaign's projects
        stay, but are not rolled on). Campaign and map files, and Undo, can still go past it, up to
        the most allowed.
        @if (!superadmin()) {
          Only superadmins can change the limits.
        }
      </p>

      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }

      @if (rows(); as all) {
        <div class="find">
          <app-search-field
            label="Search the limits"
            placeholder="Search, as tokens or tokensPerMap"
            [(value)]="query"
          />
          <label>
            <input
              type="checkbox"
              [checked]="onlyChanged()"
              (change)="onlyChanged.set(!onlyChanged())"
            />
            Only changed ({{ changed().length }})
          </label>
          @if (onlyChanged() && changed().length) {
            <app-copy-button
              class="copy"
              label="Copy changed values"
              tooltip="Copies the limits that are not the default, by their keys"
              [text]="changedText()"
            />
          }
        </div>
        <p class="sr-only" role="status">{{ found() }}</p>

        <!-- While something is looked for, the groups are others, all unfolded: folding those is not remembered. -->
        @for (group of shown(); track group.name + finding()) {
          <details
            [open]="finding() || !folded().has(group.name)"
            (toggle)="fold(group.name, $event)"
          >
            <summary>
              <app-icon [name]="group.icon" />
              <h2>{{ group.name }}</h2>
              <span class="hint">{{ group.said }}</span>
            </summary>
            <ul class="plain-list">
              @for (row of group.rows; track row.key) {
                <li [class.edited]="row.edited">
                  <div class="what">
                    <label [for]="row.key">{{ row.name }}</label>
                    @if (row.current !== row.byDefault) {
                      <span class="mark">Changed</span>
                    }
                    <code>{{ row.key }}</code>
                    @if (row.about) {
                      <p class="hint">{{ row.about }}</p>
                    }
                  </div>
                  <div class="value">
                    @if (superadmin()) {
                      <input
                        type="text"
                        inputmode="numeric"
                        autocomplete="off"
                        [id]="row.key"
                        [value]="row.text"
                        [readonly]="run.saving()"
                        [attr.aria-invalid]="!!row.problem"
                        [attr.aria-describedby]="row.key + '-range ' + row.key + '-said'"
                        (input)="type(row.key, $any($event.target).value)"
                        (keydown.enter)="save()"
                      />
                    } @else {
                      <output [id]="row.key">{{ row.current | number }}</output>
                    }
                    <span class="unit">{{ row.unit }}</span>
                  </div>
                  <div class="hint range" [id]="row.key + '-range'">
                    Default {{ row.byDefault | number }}, can be {{ row.min | number }} to
                    {{ row.max | number }}
                  </div>
                  <div class="said" [id]="row.key + '-said'">
                    @if (row.problem; as problem) {
                      <p class="problem">{{ problem }}</p>
                    }
                    @if (meanwhile().get(row.key); as entered) {
                      <p class="warning">
                        Changed to {{ row.current | number }} meanwhile; you entered {{ entered }}.
                      </p>
                    }
                    @if (row.refusal; as refusal) {
                      <p class="hint">
                        People will be told: <q>{{ refusal }}</q>
                      </p>
                    }
                    @if (row.within; as within) {
                      <p class="hint">{{ within }}</p>
                    }
                    @if (superadmin()) {
                      @if (before().get(row.key); as was) {
                        @if (was !== row.current) {
                          <p class="hint">
                            Was {{ was | number }} before your change.
                            <button
                              type="button"
                              class="small"
                              [attr.aria-label]="'Put back ' + was + ' for ' + row.name"
                              (click)="type(row.key, '' + was)"
                            >
                              Put back
                            </button>
                          </p>
                        }
                      }
                      @if (row.value !== row.byDefault) {
                        <button
                          type="button"
                          class="small"
                          [attr.aria-label]="'Set to the default: ' + row.name"
                          (click)="type(row.key, '' + row.byDefault)"
                        >
                          Set to default
                        </button>
                      }
                    }
                  </div>
                </li>
              }
            </ul>
          </details>
        } @empty {
          <p class="empty">
            {{
              onlyChanged() && !query().trim() ? 'All limits are the default.' : 'No limit found.'
            }}
          </p>
        }

        @if (superadmin()) {
          <app-save-bar
            [hidden]="!edited().length && !run.error()"
            [dirty]="edited().length > 0"
            [run]="run"
            [problem]="problem()"
            (revert)="revert()"
            (save)="save()"
          >
            <ul class="plain-list changes" aria-label="Changes not saved">
              @for (row of edited(); track row.key) {
                <li>
                  {{ row.name }}: {{ row.current | number }} &rarr;
                  {{ row.value === null ? row.text.trim() || '?' : (row.value | number) }}
                </li>
              }
            </ul>
          </app-save-bar>
        }
      } @else if (loading()) {
        <p class="empty" role="status">Loading the limits...</p>
      } @else {
        <button type="button" (click)="load()">Try again</button>
      }
    </main>
  `,
  styles: `
    .limits-icon {
      align-self: center;
      color: var(--accent);
    }
    .find {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm) var(--space-md);
      margin: var(--space-md) 0;
    }
    app-search-field {
      flex: 1 1 16rem;
      max-width: 28rem;
    }
    summary {
      padding: var(--space-sm) 0 var(--space-xs);
      cursor: pointer;
    }
    summary app-icon {
      margin-right: var(--space-sm);
      color: var(--muted);
      vertical-align: -0.2em;
    }
    summary h2 {
      display: inline;
      margin: 0 var(--space-sm) 0 0;
      font-size: var(--text-md);
    }
    details li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 13rem 16rem;
      gap: var(--space-2xs) var(--space-md);
      align-items: baseline;
      padding: var(--space-sm);
      border-bottom: 1px solid var(--border);
      /* The save bar covers the foot of the window: a field the focus goes to stays clear of it. */
      scroll-margin-bottom: 8rem;
    }
    details li input {
      width: 6.5rem;
      scroll-margin-bottom: 8rem;
    }
    details li.edited {
      background: var(--panel);
      box-shadow: inset 3px 0 var(--accent);
    }
    .what .hint,
    .said p {
      margin: 0;
    }
    code {
      margin-left: var(--space-sm);
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .mark {
      margin-left: var(--space-sm);
      color: var(--accent);
      font-size: var(--text-sm);
    }
    .value {
      white-space: nowrap;
    }
    .unit {
      margin-left: var(--space-xs);
      color: var(--muted);
    }
    .said {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs) var(--space-md);
      grid-column: 1 / -1;
    }
    .said:empty {
      display: none;
    }
    .warning {
      color: var(--warning);
    }
    app-save-bar {
      position: sticky;
      bottom: 0;
      padding: var(--space-sm);
      border-top: 1px solid var(--border);
      background: var(--panel);
    }
    app-save-bar[hidden] {
      display: none;
    }
    .changes {
      max-height: 6rem;
      overflow-y: auto;
    }
    /* A phone: a superadmin may need the page in a hurry, away from a computer. */
    @media (max-width: 700px) {
      details li {
        grid-template-columns: minmax(0, 1fr);
      }
      details li input {
        min-height: 44px;
        font-size: 16px;
      }
      summary {
        min-height: 44px;
      }
      code {
        display: block;
        margin-left: 0;
      }
      .copy {
        display: none;
      }
    }
  `,
})
export class LimitsPage implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  private readonly limits = inject(LimitsService);
  private readonly notices = inject(NoticeService);
  private readonly drafts = inject(UnsavedDrafts);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly router = inject(Router);

  protected readonly superadmin = computed(() => this.auth.status()?.role === 'SUPERADMIN');
  /** A phone, where the title has no room for more beside its buttons. */
  protected readonly narrow = mediaMatches('(max-width: 700px)');
  protected readonly subtitle = 'How long, how many and how large things may be on this server.';
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly onlyChanged = signal(false);
  protected readonly run = new SaveRun();

  /** The limits as the server last told them; null until it has. */
  private readonly stored = signal<ReadonlyMap<LimitKey, AdminLimit> | null>(null);
  /** What was typed in the fields, by the limits' keys, whether or not it differs from the value in force. */
  private readonly typed = signal<ReadonlyMap<LimitKey, string>>(new Map());
  /** The values (as shown) before this page changed them, for as long as it is open. */
  protected readonly before = signal<ReadonlyMap<LimitKey, number>>(new Map());
  /** What had been entered for the limits somebody else changed meanwhile, when it was saved. */
  protected readonly meanwhile = signal<ReadonlyMap<LimitKey, string>>(new Map());

  /** Every limit, in the order they are shown; null until they are loaded. */
  protected readonly rows = computed<readonly Row[] | null>(() => {
    const stored = this.stored();
    return (
      stored &&
      LIMIT_GROUPS.flatMap((group) => Object.keys(group.limits) as LimitKey[]).flatMap((key) => {
        const limit = stored.get(key);
        return limit ? [this.row(limit, key, stored)] : [];
      })
    );
  });
  protected readonly changed = computed(() =>
    (this.rows() ?? []).filter((row) => row.current !== row.byDefault),
  );
  protected readonly edited = computed(() => (this.rows() ?? []).filter((row) => row.edited));
  /** The rows the search and the filter find, in their groups. One that is edited stays, so that none is forgotten. */
  protected readonly shown = computed(() => {
    const found = (this.rows() ?? []).filter(
      (row) =>
        row.edited ||
        ((!this.onlyChanged() || row.current !== row.byDefault) &&
          limitFound(row.key, this.query().trim())),
    );
    return LIMIT_GROUPS.map((group) => {
      const rows = found.filter((row) => row.key in group.limits);
      return { name: group.name, icon: group.icon, rows, said: summary(rows) };
    }).filter((group) => group.rows.length);
  });
  /** Whether only some limits are shown, those looked for: then none is folded away. */
  protected readonly finding = computed(() => this.onlyChanged() || !!this.query().trim());
  /** The groups folded by hand, as this browser remembers them. */
  protected readonly folded = signal<ReadonlySet<string>>(new Set(foldedSections(LIMIT_FOLDS_KEY)));
  /** How many limits are shown, for a screen reader. */
  protected readonly found = computed(() => {
    const count = this.shown().reduce((sum, group) => sum + group.rows.length, 0);
    return this.query().trim() || this.onlyChanged()
      ? `${count} ${count === 1 ? 'limit' : 'limits'} found`
      : '';
  });
  protected readonly problem = computed(() => {
    const row = this.edited().find((edited) => edited.problem);
    return row ? `${row.name}: ${row.problem}` : null;
  });
  /** The changed limits as the code has them: a line for each, a file's size in bytes. */
  protected readonly changedText = computed(() =>
    this.changed()
      .map((row) => `${row.key}: ${this.stored()?.get(row.key)?.current}`)
      .join('\n'),
  );

  async ngOnInit(): Promise<void> {
    await this.load();
    afterNextRender(
      () =>
        this.element.nativeElement.querySelector<HTMLElement>('app-search-field input')?.focus(),
      { injector: this.injector },
    );
  }

  /** Whether the page has changes that are not saved (see unsavedChangesGuard). */
  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [limits] = await Promise.all([
        firstValueFrom(this.adminApi.limits()),
        this.auth.load(),
      ]);
      this.show(limits);
    } catch (e) {
      this.error.set(errorText(e, 'Could not load the limits.'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Remembers that a group was folded or unfolded, unless that was while something is looked for. */
  protected fold(group: string, event: Event): void {
    const isFolded = !(event.target as HTMLDetailsElement).open;
    if (!this.finding() && isFolded !== this.folded().has(group)) {
      rememberFolded(LIMIT_FOLDS_KEY, group, isFolded);
      this.folded.update((folded) => {
        const others = [...folded].filter((name) => name !== group);
        return new Set(isFolded ? [...others, group] : others);
      });
    }
  }

  protected type(key: LimitKey, text: string): void {
    this.run.error.set(null);
    this.typed.update((typed) => new Map(typed).set(key, text));
  }

  protected revert(): void {
    this.run.error.set(null);
    this.typed.set(new Map());
    this.meanwhile.set(new Map());
  }

  protected async save(): Promise<void> {
    const rows = this.edited();
    if (!rows.length || this.problem() || this.run.saving()) {
      return;
    }
    const drastic = rows.filter((row) => (row.value ?? 0) < row.current * DRASTIC);
    if (drastic.length && !(await this.sure(drastic))) {
      return;
    }
    const values = new Map(rows.map((row) => [row.key, inUnits(row.key, row.value ?? 0)]));
    const was = new Map(rows.map((row) => [row.key, this.stored()?.get(row.key)?.current ?? 0]));
    if (!(await this.send(values, was))) {
      return;
    }
    this.before.update((before) => {
      const now = new Map(before);
      rows.filter((row) => !now.has(row.key)).forEach((row) => now.set(row.key, row.current));
      return now;
    });
    this.notices.info('Limits saved.', {
      label: 'Undo',
      run: () => void this.undo(was, values),
    });
  }

  private sure(rows: readonly Row[]): Promise<boolean> {
    const list = rows.map((row) => `${row.name}: ${row.current} to ${row.value}`).join('; ');
    return this.confirm.ask({
      heading: 'Lower this much?',
      message: `${list}. It applies to every campaign at once.`,
      confirmLabel: 'Lower',
    });
  }

  /** Puts back what a save changed, unless somebody changed it again since. */
  private async undo(
    values: ReadonlyMap<LimitKey, number>,
    was: ReadonlyMap<LimitKey, number>,
  ): Promise<void> {
    if (await this.send(values, was)) {
      this.notices.success('The limits are as before.');
    } else {
      this.notices.error(this.run.error() ?? 'Could not put the limits back.');
    }
  }

  /** Sends new values, in the server's units, for limits that {@code was} says the values of; whether it saved them. */
  private async send(
    values: ReadonlyMap<LimitKey, number>,
    was: ReadonlyMap<LimitKey, number>,
  ): Promise<boolean> {
    let unsure: string | null = null;
    const saved = await this.run.run(async () => {
      try {
        const limits = await firstValueFrom(
          this.adminApi.changeLimits(Object.fromEntries(values), Object.fromEntries(was)),
        );
        this.typed.update((typed) => new Map([...typed].filter(([key]) => !values.has(key))));
        this.meanwhile.set(new Map());
        this.show(limits);
        void this.limits.load();
      } catch (e) {
        if (apiError(e)?.status === 409) {
          await this.showMeanwhile(was);
        } else if (leavesOpen(e) && apiError(e)?.status !== 503) {
          await this.reload();
          unsure = uncertain(e, 'the limits were changed', 'The page shows them as they are now.');
        }
        throw e;
      }
    }, 'Could not save the limits.');
    if (unsure) {
      this.run.error.set(unsure);
    }
    return saved;
  }

  /** Loads the limits again after some were changed by somebody else, and says so at those. */
  private async showMeanwhile(was: ReadonlyMap<LimitKey, number>): Promise<void> {
    const entered = new Map(this.edited().map((row) => [row.key, row.text.trim()]));
    await this.reload();
    this.meanwhile.set(
      new Map([...entered].filter(([key]) => this.stored()?.get(key)?.current !== was.get(key))),
    );
    // It is said at the limits, so those are not to be folded away; the next visit folds them again
    this.folded.update(
      (folded) =>
        new Set(
          [...folded].filter(
            (name) =>
              !LIMIT_GROUPS.some(
                (group) =>
                  group.name === name &&
                  [...this.meanwhile().keys()].some((key) => key in group.limits),
              ),
          ),
        ),
    );
  }

  /** Loads the limits once more, keeping what is typed; when that fails, they stay as they were. */
  private async reload(): Promise<void> {
    try {
      this.show(await firstValueFrom(this.adminApi.limits()));
    } catch {
      // Why the save failed is said already.
    }
  }

  private show(limits: readonly AdminLimit[]): void {
    this.stored.set(
      new Map(
        limits.flatMap((limit) =>
          Object.hasOwn(BUILT_IN_LIMITS, limit.key) ? [[limit.key as LimitKey, limit]] : [],
        ),
      ),
    );
  }

  private row(limit: AdminLimit, key: LimitKey, all: ReadonlyMap<LimitKey, AdminLimit>): Row {
    const [current, byDefault, min, max] = [
      limit.current,
      limit.byDefault,
      limit.min,
      limit.max,
    ].map((value) => shownAs(key, value));
    const text = this.typed().get(key) ?? String(current);
    const value = /^\d{1,12}$/.test(text.trim()) ? Number(text) : null;
    const outer = WITHIN[key];
    const most = outer && all.get(outer);
    const problem =
      value === null
        ? 'Enter a whole number'
        : value < min || value > max
          ? `It can be from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}`
          : null;
    return {
      key,
      name: LIMIT_TEXTS[key].name,
      about: LIMIT_TEXTS[key].about,
      unit: unitOf(key),
      current,
      byDefault,
      min,
      max,
      text,
      value,
      edited: value !== current,
      problem,
      refusal: value !== null && value !== current && !problem ? refusalOf(key, value) : null,
      within:
        outer && most && most.current < limit.current
          ? `"${LIMIT_TEXTS[outer].name}" is ${shownAs(outer, most.current)}${unitOf(outer) && ` ${unitOf(outer)}`}, so this has no effect above that.`
          : null,
    };
  }
}

/** What a group's heading says of its limits, folded or not: "12 limits, 2 changed, 1 not saved". */
function summary(rows: readonly Row[]): string {
  const changed = rows.filter((row) => row.current !== row.byDefault).length;
  const edited = rows.filter((row) => row.edited).length;
  return [
    `${rows.length} ${rows.length === 1 ? 'limit' : 'limits'}`,
    ...(changed ? [`${changed} changed`] : []),
    ...(edited ? [`${edited} not saved`] : []),
  ].join(', ');
}

/** A value of the server's in the unit it is shown in. */
function shownAs(key: LimitKey, value: number): number {
  return unitOf(key) === 'MB' ? Math.floor(value / MEGABYTE) : value;
}

/** A value shown, in the server's unit. */
function inUnits(key: LimitKey, value: number): number {
  return unitOf(key) === 'MB' ? value * MEGABYTE : value;
}
