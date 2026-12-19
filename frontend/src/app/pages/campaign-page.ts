import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import { Icon } from '../ui/icon';
import { CampaignToolsEditor } from './campaign-tools-editor';
import { CampaignWallsEditor } from './campaign-walls-editor';
import { ToolSwitch } from '../core/tool-switch';
import { isArray, readJson, writeJson } from '../core/storage';
import { InfoTip } from '../ui/info-tip';
import { PageHeader } from '../ui/page-header';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { CampaignDerivedValuesEditor } from './campaign-derived-values-editor';
import { CampaignFieldsEditor } from './campaign-fields-editor';
import { CampaignGearEditor } from './campaign-gear-editor';
import { CampaignCreaturesEditor } from './campaign-creatures-editor';
import { CampaignInitiativeEditor } from './campaign-initiative-editor';
import { CampaignTestsEditor } from './campaign-tests-editor';
import { CampaignTimeEditor } from './campaign-time-editor';
import { CampaignDistancesEditor } from './campaign-distances-editor';
import { CampaignArchive } from './campaign-archive';
import { CampaignNameEditor } from './campaign-name-editor';
import { CampaignPictureEditor } from './campaign-picture-editor';
import { CampaignPicturesLink } from './pictures/campaign-pictures-link';
import { CampaignSettingsFile } from './campaign-settings-file';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CampaignSkillsEditor } from './campaign-skills-editor';
import { CampaignStatesEditor } from './campaign-states-editor';
import { CampaignStatsEditor } from './campaign-stats-editor';
import { CampaignTableProjectsEditor } from './campaign-table-projects-editor';
import { HitLocationsEditor } from './hit-locations-editor';
import { SECTION_HEADING_STYLES } from './page-styles';
import { CampaignDiscordEditor } from './campaign-discord-editor';
import { CampaignResourcesEditor } from './campaign-resources-editor';
import { CampaignSafetyEditor } from './campaign-safety-editor';
import { DISCORD_SETUP_QUERY, DiscordChannel } from '../core/discord-channel.service';

/** The sections of the page, folded open and closed. */
type Fold =
  | 'states'
  | 'hitPoints'
  | 'stats'
  | 'fields'
  | 'derived'
  | 'resources'
  | 'initiative'
  | 'tests'
  | 'time'
  | 'distances'
  | 'creatures'
  | 'skills'
  | 'gear'
  | 'layout'
  | 'tables'
  | 'discord';
const FOLDS: readonly Fold[] = [
  'states',
  'hitPoints',
  'stats',
  'fields',
  'derived',
  'resources',
  'initiative',
  'tests',
  'time',
  'distances',
  'creatures',
  'skills',
  'gear',
  'layout',
  'tables',
  'discord',
];

/** The open sections, kept for this browser tab (sessionStorage survives a reload) so the page opens as it was left. */
const OPEN_KEY = 'rrpg.campaignView';

function storedOpen(): Fold[] {
  return readJson(OPEN_KEY, isArray, [], 'session').filter((f): f is Fold =>
    FOLDS.includes(f as Fold),
  );
}

/** Without storage the page just opens with every section folded. */
function storeOpen(open: readonly Fold[]): void {
  writeJson(OPEN_KEY, open, 'session');
}

/**
 * GM: what is set up for the whole campaign, apart from the preferences each user keeps in their own browser (the
 * Settings page): its name and picture, its Discord channel, the tools of the board it has, the safety card at the table, its files, its Game System (what the Game System file
 * carries: under Character the attributes, derived values, skills and stats, then distances, gear, hit points,
 * initiative, the sheet layout, PC/NPC states and tests), and its creatures and table projects. Each section is saved
 * on its own; leaving the page or closing the tab with one unsaved asks first ({@link UnsavedDrafts}, and
 * {@link unsavedChangesGuard} on its route). Opened with ?open=discord (the board's links to the channel's setup), it
 * opens at the Discord section.
 */
@Component({
  selector: 'app-campaign-page',
  providers: [UnsavedDrafts],
  imports: [
    PageHeader,
    CampaignGearEditor,
    CampaignCreaturesEditor,
    CampaignNameEditor,
    CampaignPictureEditor,
    CampaignPicturesLink,
    CampaignSettingsFile,
    RouterLink,
    CampaignArchive,
    CampaignStatesEditor,
    CampaignSkillsEditor,
    CampaignStatsEditor,
    CampaignTableProjectsEditor,
    CampaignDerivedValuesEditor,
    CampaignFieldsEditor,
    CampaignInitiativeEditor,
    CampaignTestsEditor,
    CampaignTimeEditor,
    CampaignDistancesEditor,
    HitLocationsEditor,
    InfoTip,
    CampaignDiscordEditor,
    CampaignResourcesEditor,
    CampaignSafetyEditor,
    CampaignToolsEditor,
    CampaignWallsEditor,
    Icon,
  ],
  template: `
    <main class="page">
      <app-page-header
        heading="Campaign"
        subtitle="Set up for the whole campaign. Your own preferences are in Settings."
      />
      <div class="panel">
        <app-campaign-name-editor class="campaign-name" />
        <app-campaign-picture-editor class="campaign-picture" aria-labelledby="picture-heading" />
        @if (discord.settings()?.available !== false) {
          <details
            class="fold discord"
            [open]="open().has('discord')"
            (toggle)="setOpen('discord', $event)"
          >
            <summary class="heading">
              <h2>Discord</h2>
              <span class="fold-status" [class.stopped]="discordStatus() === 'stopped'">{{
                discordStatus() === 'stopped'
                  ? '⚠ stopped'
                  : discordStatus() === 'connected'
                    ? 'connected'
                    : discordStatus() === 'none'
                      ? 'not connected'
                      : ''
              }}</span>
              <app-info-tip
                (click)="$event.preventDefault()"
                tipId="discord-info"
                label="About Discord"
                text="Connect your group's Discord channel and the game posts there: the session starting (Announce on Discord in the board's People box), handouts you open for all the players, and the turns of players away from the board."
              />
            </summary>
            <app-campaign-discord-editor />
          </details>
        }
        <section class="tools" aria-labelledby="tools-heading">
          <h2 id="tools-heading">Tools on the board</h2>
          <app-campaign-tools-editor />
        </section>
        @if (toolSwitch.has('WALLS')) {
          <section class="walls" aria-labelledby="walls-heading">
            <h2 id="walls-heading">Walls and doors</h2>
            <app-campaign-walls-editor />
          </section>
        }
        <section class="at-table" aria-labelledby="at-table-heading">
          <h2 id="at-table-heading">At the table</h2>
          <app-campaign-safety-editor />
        </section>
        <section class="files" aria-labelledby="files-heading">
          <h2 id="files-heading">Files</h2>
          <div class="file-row">
            <h3>Game System</h3>
            <p class="hint shared">
              Everything under Game System below, as one file to reuse in another campaign.
              Uploading one replaces it; what the file leaves out is emptied.
            </p>
            <app-campaign-settings-file />
          </div>
          <div class="file-row">
            <h3>Whole campaign</h3>
            <p class="hint shared">
              Everything in it, its maps, PCs, NPCs, sheets, notes and pictures, as a backup or to
              move it to another server. Importing a campaign file makes a new campaign; this one
              stays as it is.
            </p>
            <app-campaign-archive />
          </div>
          <div class="file-row">
            <h3>Pictures</h3>
            <app-campaign-pictures-link />
          </div>
        </section>
        <section class="game-system" aria-labelledby="game-system-heading">
          <h2 id="game-system-heading">Game System</h2>
          @if (!toolSwitch.has('SHEET')) {
            <p class="banner warning sheet-off" role="note">
              <app-icon name="warning" [size]="16" />
              Sheet is off on the board, so the character sheets set up here are not shown there.
              <button type="button" class="small" (click)="toolSwitch.turnOn('SHEET', false)">
                Turn on Sheet
              </button>
            </p>
          }
          <div class="group">
            <section class="character" aria-labelledby="character-heading">
              <h3 id="character-heading">Character</h3>
              <div class="group">
                <details
                  class="fold"
                  [open]="open().has('fields')"
                  (toggle)="setOpen('fields', $event)"
                >
                  <summary class="heading">
                    <h4>Attributes</h4>
                    <app-info-tip
                      (click)="$event.preventDefault()"
                      tipId="attributes-info"
                      label="About attributes"
                      text="What each PC and NPC sheet can say besides its stats, such as a race: text or a number, with the values allowed if you list them. Set on the sheet, shown where the sheet layout puts it, and read by derived value formulas by key."
                    />
                  </summary>
                  <app-campaign-fields-editor />
                </details>
                <details
                  class="fold"
                  [open]="open().has('derived')"
                  (toggle)="setOpen('derived', $event)"
                >
                  <summary class="heading">
                    <h4>Derived values</h4>
                    <app-info-tip
                      (click)="$event.preventDefault()"
                      tipId="derived-values-info"
                      label="About derived values"
                      text="Values every PC and NPC sheet shows, worked out from its stats, such as a damage bonus. A formula can roll the tables of the campaign's table projects; sheet text can show a value with {name}."
                    />
                  </summary>
                  <app-campaign-derived-values-editor />
                </details>
                <details
                  class="fold"
                  [open]="open().has('resources')"
                  (toggle)="setOpen('resources', $event)"
                >
                  <summary class="heading">
                    <h4>Resources</h4>
                    <app-info-tip
                      (click)="$event.preventDefault()"
                      tipId="resources-info"
                      label="About resources"
                      text="What PC and NPC sheets spend and get back, such as magic points, spell slots, arrows or Bennies, with − and + on the sheet and in the PC/NPC list. The campaign's rests bring them back: the GM gives one from the turn bar."
                    />
                  </summary>
                  <app-campaign-resources-editor />
                </details>
                <details
                  class="fold"
                  [open]="open().has('skills')"
                  (toggle)="setOpen('skills', $event)"
                >
                  <summary class="heading">
                    <h4>Skills</h4>
                    <app-info-tip
                      (click)="$event.preventDefault()"
                      tipId="skills-info"
                      label="About skills"
                      text="The skills every downloaded sheet file lists, also those a PC or NPC has no value in, in this order. Groups go into the files as comments above their skills. Sheets keep their values by skill name: taking a skill off the list leaves it on the sheets, renaming one renames it on them."
                    />
                  </summary>
                  <app-campaign-skills-editor />
                </details>
                <details
                  class="fold"
                  [open]="open().has('stats')"
                  (toggle)="setOpen('stats', $event)"
                >
                  <summary class="heading">
                    <h4>Stats</h4>
                    <app-info-tip
                      (click)="$event.preventDefault()"
                      tipId="stats-info"
                      label="About stats"
                      text="The stats every character sheet has a value for. Sheet files name them by their abbreviation; select a PC or NPC on the board to see, download or upload its sheet."
                    />
                  </summary>
                  <app-campaign-stats-editor />
                </details>
              </div>
            </section>
            <details
              class="fold"
              [open]="open().has('distances')"
              (toggle)="setOpen('distances', $event)"
            >
              <summary class="heading">
                <h3>Distances</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="distances-info"
                  label="About distances"
                  text="How long a square of the board is in the game, and how diagonal steps count, for the ruler (T) and the distance a dragged PC or NPC went. Distances stay stored in squares: changing them changes no vision or light."
                />
              </summary>
              <app-campaign-distances-editor />
            </details>
            <details class="fold" [open]="open().has('gear')" (toggle)="setOpen('gear', $event)">
              <summary class="heading">
                <h3>Gear</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="gear-info"
                  label="About gear"
                  text="Armor, items and effects that change armor points (with armor points switched on under Hit points), stats and skills while they are on. PCs and NPCs get their own copies from this library on their sheets, where they are turned on and off; changing the library leaves those copies as they are."
                />
              </summary>
              <app-campaign-gear-editor />
            </details>
            <details
              class="fold"
              [open]="open().has('hitPoints')"
              (toggle)="setOpen('hitPoints', $event)"
            >
              <summary class="heading">
                <h3>Hit points</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="hit-locations-info"
                  label="About hit points"
                  text="Whether PCs and NPCs have Total HP, and their hit locations: a roll of the die picks the location that is hit (RuneQuest style). Total HP without hit locations is D&amp;D style."
                />
              </summary>
              <app-hit-locations-editor />
            </details>
            <details
              class="fold"
              [open]="open().has('initiative')"
              (toggle)="setOpen('initiative', $event)"
            >
              <summary class="heading">
                <h3>Initiative</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="initiative-info"
                  label="About initiative"
                  text="Who acts when in a fight: the GM starts one on a map, every PC and NPC in it gets a value, rolled or typed, and has its turn in their order. A preset fills in a game's rules: D&amp;D, Drakar och Demoner, RuneQuest's strike ranks and more."
                />
              </summary>
              <app-campaign-initiative-editor />
            </details>
            <details
              class="fold"
              [open]="open().has('layout')"
              (toggle)="setOpen('layout', $event)"
            >
              <summary class="heading">
                <h3>Sheet layout</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="sheet-layout-info"
                  label="About the sheet layout"
                  text="Where the parts of every PC and NPC sheet go: stats, skills and each skill group, hit points, gear and weapons, side by side in rows or one below the other. The sheet window over the board shows the rows side by side; the narrow Sheet section wraps them."
                />
              </summary>
              <p class="hint">
                The parts of the sheet, single stats, values and HP rows, texts, spacers and
                dividers, in boxes of rows and columns with widths and weights, laid out in the
                sheet designer. A part the layout leaves out shows below it.
              </p>
              <a class="button primary" routerLink="/campaign/sheet-designer">Sheet designer</a>
            </details>
            <details
              class="fold"
              [open]="open().has('states')"
              (toggle)="setOpen('states', $event)"
            >
              <summary class="heading">
                <h3>States</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="states-info"
                  label="About states"
                  text="Shift+click a PC or NPC on the board to set its states, on maps with Track states switched on in the Map panel. States with Turns can be set for a number of turns, which New turn counts down. A PC or NPC in a state without May act is marked as having acted, every turn it is in it."
                />
              </summary>
              <app-campaign-states-editor />
            </details>
            <details class="fold" [open]="open().has('tests')" (toggle)="setOpen('tests', $event)">
              <summary class="heading">
                <h3>Tests</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="tests-info"
                  label="About tests"
                  text="How a click on a skill, a stat or a weapon on a sheet is rolled and judged: d100 under the skill, d20 plus the bonus, and the levels beyond success and failure, such as a critical or a fumble. A preset fills in a game's rules: RuneQuest, Drakar och Demoner, Dragonbane, D&amp;D and more."
                />
              </summary>
              <app-campaign-tests-editor />
            </details>
            <details class="fold" [open]="open().has('time')" (toggle)="setOpen('time', $event)">
              <summary class="heading">
                <h3>Time</h3>
                <app-info-tip
                  (click)="$event.preventDefault()"
                  tipId="time-info"
                  label="About in-game time"
                  text="The day and hour in the game, shown in the board's top bar while the GM keeps it. The GM moves it on there; rounds, turns outside fights and rests move it on as long as they take. Lights PCs and NPCs carry can burn for a while and go out."
                />
              </summary>
              <app-campaign-time-editor />
            </details>
          </div>
        </section>
        <details
          class="fold"
          [open]="open().has('creatures')"
          (toggle)="setOpen('creatures', $event)"
        >
          <summary class="heading">
            <h2>Creatures</h2>
            <app-info-tip
              (click)="$event.preventDefault()"
              tipId="creatures-info"
              label="About creatures"
              text="NPCs kept with their sheet and look, to add again from + NPC on the board: typing a creature's name there, or picking it from the book, adds it with its sheet, numbered on from those on the map. Each NPC gets its own copy, which changing the creature leaves as it is. Only the GM sees them."
            />
          </summary>
          <app-campaign-creatures-editor />
        </details>
        <details class="fold" [open]="open().has('tables')" (toggle)="setOpen('tables', $event)">
          <summary class="heading">
            <h2>Table projects</h2>
            <app-info-tip
              (click)="$event.preventDefault()"
              tipId="table-projects-info"
              label="About table projects"
              text="Random-table projects linked to the campaign: derived values roll their tables, and their NPC forms are offered under Creatures and in + NPC, rolled anew for each NPC, and their hit location tables under Hit points. Linking a project lets every GM of the campaign roll it. A campaign file doesn't carry the links: link the projects again after importing one."
            />
          </summary>
          <app-campaign-table-projects-editor />
        </details>
      </div>
    </main>
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      /* The Discord channel in a word beside its heading, so it shows with the section folded. */
      .fold-status {
        margin-left: var(--space-sm);
        color: var(--muted);
        font-size: var(--text-sm);
      }
      .fold-status.stopped {
        color: var(--error);
      }
      a.button {
        padding: var(--space-xs) var(--space-md);
      }
      /* Apart from the text above it, which it would otherwise touch. */
      .hint + a.button {
        margin-top: var(--space-md);
      }
      main {
        --page-width: 48rem;
      }
      .panel {
        padding: var(--space-lg);
        background: var(--panel);
        border: 1px solid var(--border);
        border-radius: var(--radius);
      }
      .heading {
        display: flex;
        align-items: center;
        margin-bottom: var(--space-sm);
      }
      .heading h2,
      .heading h3 {
        margin: 0;
      }
      .heading h3,
      .heading h4 {
        font-size: var(--text-md);
      }
      .heading h4 {
        margin: 0;
      }
      /* Above the files, apart from them; scrolled to with some room above it (the board's links to it). */
      .discord {
        margin-bottom: var(--space-xl);
      }
      .discord > summary {
        scroll-margin-top: var(--space-lg);
      }
      /*
       * The Game System, what its file carries, together under one heading apart from the rest of the campaign; within
       * it, under Character, what every PC and NPC sheet is made of.
       */
      .game-system {
        margin-bottom: var(--space-xl);
        padding-bottom: 1.25rem;
        border-bottom: 1px solid var(--border);
      }
      .group {
        padding-left: var(--space-md);
        border-left: 2px solid var(--border);
      }
      .character {
        margin-bottom: var(--space-md);
      }
      .character > h3 {
        margin: 0 0 var(--space-sm);
        font-size: var(--text-md);
      }
      .fold + .fold {
        margin-top: var(--space-md);
      }
      .fold > summary {
        cursor: pointer;
        list-style: none;
        user-select: none;
      }
      .fold > summary::-webkit-details-marker {
        display: none;
      }
      .fold > summary::before {
        content: '';
        flex-shrink: 0;
        width: 0;
        height: 0;
        margin-right: 0.45rem;
        border-left: 0.35rem solid var(--muted);
        border-top: 0.3rem solid transparent;
        border-bottom: 0.3rem solid transparent;
        transition: transform 0.15s;
      }
      .fold[open] > summary::before {
        transform: rotate(90deg);
      }
      .fold:not([open]) > summary {
        margin-bottom: 0;
      }
      .campaign-name {
        margin-bottom: 1.25rem;
      }
      .campaign-picture {
        margin-bottom: var(--space-xl);
      }
      .tools,
      .at-table,
      .files {
        margin-bottom: var(--space-xl);
        padding-bottom: 1.25rem;
        border-bottom: 1px solid var(--border);
      }
      .sheet-off {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-sm);
        margin: 0 0 var(--space-md);
      }
      .file-row + .file-row {
        margin-top: var(--space-lg);
      }
      h3 {
        margin: 0 0 var(--space-xs);
        font-size: var(--text-sm);
      }
      .shared {
        margin: 0 0 var(--space-sm);
      }
    `,
  ],
})
export class CampaignPage implements HasUnsavedChanges {
  protected readonly discord = inject(DiscordChannel);
  protected readonly toolSwitch = inject(ToolSwitch);
  /** The Discord channel in a word, for its heading; null until it is loaded. */
  protected readonly discordStatus = computed(() => {
    const settings = this.discord.settings();
    if (!settings) {
      return null;
    }
    return settings.stoppedAt ? 'stopped' : settings.connected ? 'connected' : 'none';
  });
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Whether the page was opened at its Discord section (the board's People box and its notice that posting stopped). */
  private readonly toDiscord =
    this.route?.snapshot.queryParamMap.get('open') === DISCORD_SETUP_QUERY.open;
  /**
   * The sections that are open; Creatures too when the page is opened for a creature (+ NPC's Edit link), and Discord
   * when it is opened at it.
   */
  protected readonly open = signal<ReadonlySet<Fold>>(
    new Set([
      ...storedOpen(),
      ...(this.route?.snapshot.queryParamMap.has('creature') ? (['creatures'] as const) : []),
      ...(this.toDiscord ? (['discord'] as const) : []),
    ]),
  );
  private readonly drafts = inject(UnsavedDrafts, { self: true });

  constructor() {
    effect(() => storeOpen([...this.open()]));
    if (this.toDiscord) {
      afterNextRender(() => this.showDiscord());
    }
  }

  /**
   * Brings the Discord section into sight with the keyboard on its heading, and takes the query that asked for it off
   * the address, so a reload opens the page as it was left.
   */
  private showDiscord(): void {
    const heading = this.host.nativeElement.querySelector<HTMLElement>('details.discord > summary');
    heading?.scrollIntoView?.({ block: 'start' });
    heading?.focus({ preventScroll: true });
    void this.router.navigate([], {
      relativeTo: this.route ?? undefined,
      queryParams: { open: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Whether a section has changes that are not saved. */
  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  protected setOpen(fold: Fold, event: Event): void {
    const isOpen = (event.target as HTMLDetailsElement).open;
    if (isOpen !== this.open().has(fold)) {
      this.open.update((folds) => {
        const next = new Set(folds);
        if (isOpen) {
          next.add(fold);
        } else {
          next.delete(fold);
        }
        return next;
      });
    }
  }
}
