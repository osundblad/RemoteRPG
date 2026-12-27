import { computed, DestroyRef, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { pingColor } from '../../board/ping-color';
import { placementAreas } from '../../board/placement-areas';
import { errorText } from '../../core/api-error';
import { BoardStore } from '../../core/board.store';
import { Encounter, Journey, JourneyCommands } from '../../core/commands/journey-commands';
import { MapCommands } from '../../core/commands/map-commands';
import { dayTimeText, isNight, MINUTE, timeRunning } from '../../core/game-time';
import { hexCenter, isHexes } from '../../core/hexes';
import type { MapState, Token, TravelMap, TravelSuggestion, TravelWay } from '../../core/models';
import type { Point } from '../../core/point';
import { hexFacts } from '../../travel/hex-facts';
import { LandGrid } from '../../travel/land-grid';
import {
  firstPart,
  hexCount,
  hoursText,
  nightFalls,
  Route,
  totalMinutes,
  TravelLand,
  untilNightfall,
} from '../../travel/travel-time';
import { NoticeService } from '../../ui/notices';
import { BoardTokens } from './board-tokens';
import { BoardTravel } from './board-travel';
import { BoardUndo } from './board-undo';

/** How long the party stands in each hex before it goes on, and the longest a whole journey takes on the screen. */
const PAUSE_MS = 650;
const JOURNEY_MS = 8_000;

/** The color of the way to the hex picked. */
const PICKED_WAY_COLOR = '#ffffff';

/** A way drawn on a travel map, from hex to hex. */
export interface ShownWay {
  readonly hexes: readonly number[];
  readonly color: string;
}

/** A route a player suggests, with who they are and how long it takes. */
export interface SuggestedWay extends TravelSuggestion {
  readonly name: string;
  readonly color: string;
  /** The route as it can be gone; null when it cannot, which the player may not know. */
  readonly route: Route | null;
}

/** A journey under way: how many of its hexes the party has gone. */
export interface UnderWay {
  readonly hexes: number;
  readonly of: number;
}

/**
 * Something met on the way. Until the GM has said what to do (`asked`) nobody has moved, and nobody else knows of it;
 * after Stop there the party stands where it is, and the GM may take everyone to a map for it.
 */
export interface Met extends Encounter {
  readonly asked: boolean;
  readonly mapId: string;
  /** The whole way it is on. */
  readonly route: Route;
  /** The land it is in, as "Hills, conifer forest". */
  readonly land: string | null;
  /** When the party would be there; null while the in-game time is not kept. */
  readonly when: string | null;
  /** What else would be met, further on. */
  readonly later: readonly Encounter[];
}

/**
 * Traveling over the travel map shown: the way to the hex picked and the time it takes, the party's journeys, the
 * routes the players suggest, who the party is, and going to a site's own map and back with everyone. A journey is gone
 * hex by hex, each asked of the server by this page, so that the GM can halt it. Provided by the board page.
 */
@Injectable()
export class BoardJourney {
  private readonly store = inject(BoardStore);
  private readonly commands = inject(JourneyCommands);
  private readonly mapCommands = inject(MapCommands);
  private readonly boardTravel = inject(BoardTravel);
  private readonly tokens = inject(BoardTokens);
  private readonly undo = inject(BoardUndo);
  private readonly notices = inject(NoticeService);

  /** How the party travels. */
  readonly way = linkedSignal<unknown, TravelWay>({
    source: () => this.store.activeMapId(),
    computation: () => 'FOOT',
  });
  /** The suggested route looked at, until another hex is picked or the party travels another way. */
  private readonly looking = signal<TravelSuggestion | null>(null);
  readonly lookedAt = computed(() => {
    const looking = this.looking();
    return looking && looking.way === this.way() && this.picked() === looking.hexes.at(-1)
      ? (this.suggestions().find((s) => s.participantId === looking.participantId) ?? null)
      : null;
  });

  private readonly travel = this.boardTravel.travel;
  private readonly picked = this.boardTravel.pickedHex;
  private readonly from = computed(() => this.travel()?.party.hex ?? null);
  /** The travel map but for what changes neither the land nor how long it takes, such as the players' suggestions. */
  private readonly ground = computed(() => this.travel(), { equal: sameGround });
  private readonly shape = computed(() => this.store.activeMap()?.gridShape);
  private readonly land = computed(() => {
    const travel = this.ground();
    const shape = this.shape();
    return travel && isHexes(shape)
      ? new TravelLand(travel, new LandGrid(shape, travel.columns, travel.rows))
      : null;
  });

  /** Whether there is a way to tell about: a hex is picked, and the party is on the map, in another. */
  readonly asked = computed(() => {
    const from = this.from();
    return from !== null && this.picked() !== null && this.picked() !== from;
  });
  /** The way to the hex picked: the suggested one looked at where it can be gone, or else the quickest. */
  readonly route = computed<Route | null>(() => {
    const from = this.from();
    const to = this.picked();
    return this.asked()
      ? (this.lookedAt()?.route ?? this.land()?.quickest(this.way(), from!, to!) ?? null)
      : null;
  });
  readonly breakdown = computed(() => {
    const route = this.route();
    return route ? this.land()!.breakdown(route) : [];
  });
  readonly km = computed(() => {
    const route = this.route();
    return route ? this.land()!.km(route) : 0;
  });
  /** Whether the time told is a guess, as the viewer does not know every hex. */
  readonly guesses = computed(() => {
    const route = this.route();
    return !!route && this.land()!.guesses(route);
  });

  private readonly now = computed(() => {
    const time = this.store.board()?.settings.time;
    return timeRunning(time) ? time.now : null;
  });
  /** When the party would be there, as "Day 4 · 02:20 (night)"; null while the in-game time is not kept. */
  readonly arrival = computed(() => {
    const route = this.route();
    const now = this.now();
    if (!route || now === null) {
      return null;
    }
    return momentText(now + totalMinutes(route) * MINUTE);
  });
  /** Whether night falls on the way, and the part of it gone by then; null when that is none. */
  readonly nightFalls = computed(() => {
    const route = this.route();
    const now = this.now();
    return !!route && now !== null && nightFalls(route, now);
  });
  readonly untilNightfall = computed(() => {
    const route = this.route();
    const now = this.now();
    return route && now !== null ? untilNightfall(route, now) : null;
  });

  /** Whether the players see the map: the party travels only there. */
  readonly shownToPlayers = computed(() => this.store.activeMap()?.revealed ?? false);
  /** Whether the viewer suggests ways: a player, for whom the GM moves the party. */
  readonly maySuggest = computed(() => !this.store.isGm() && this.travel() !== null);

  // The journey.

  private readonly traveling = signal<UnderWay | null>(null);
  /** The journey under way; null while there is none. */
  readonly underWay = this.traveling.asReadonly();
  private halted = false;
  private gone = false;
  /** Ends the pause between two hexes. */
  private wake: () => void = () => undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      this.halt();
    });
  }

  // What is met on the way.

  private readonly meeting = signal<Met | null>(null);
  /** What is met on the way, for the GM alone; null for nothing. */
  readonly met = this.meeting.asReadonly();
  private rolling = false;

  /**
   * GM: the party travels the route. What it would meet on the way is rolled for first, before anybody moves: then the
   * GM is asked what to do.
   */
  async go(route: Route): Promise<void> {
    const mapId = this.store.activeMap()?.id;
    if (!mapId || this.traveling() || this.rolling) {
      return;
    }
    this.meeting.set(null);
    let met: Encounter[] = [];
    if (this.travel()?.rules?.encounters.length) {
      this.rolling = true;
      try {
        met = await this.commands.encounters(mapId, route.hexes, route.way);
      } catch (e) {
        if (!this.gone) {
          this.notices.error(errorText(e, 'What the party meets could not be rolled.'));
        }
        return;
      } finally {
        this.rolling = false;
      }
    }
    if (!this.gone) {
      await this.meetOrTravel(mapId, route, met);
    }
  }

  /** Asks the GM about the first of what is met; with nothing (more) to meet the party travels. */
  private async meetOrTravel(
    mapId: string,
    route: Route,
    [first, ...later]: readonly Encounter[],
  ): Promise<void> {
    if (!first) {
      this.meeting.set(null);
      await this.travelTo(mapId, route);
      return;
    }
    const now = this.now();
    const travel = this.mapOf(mapId)?.travel;
    this.meeting.set({
      ...first,
      ...{ asked: true, mapId, route, later },
      land: travel ? hexFacts(travel, route.hexes[first.hexes - 1]).land : null,
      when:
        now === null
          ? null
          : momentText(now + totalMinutes(firstPart(route, first.hexes)) * MINUTE),
    });
    this.picked.set(null);
  }

  /** GM: the party travels to where it meets it, and no further. */
  async stopThere(): Promise<void> {
    const met = this.meeting();
    if (met?.asked && !this.traveling()) {
      this.meeting.set(null);
      if (await this.travelTo(met.mapId, firstPart(met.route, met.hexes))) {
        this.meeting.set({ ...met, asked: false });
      }
    }
  }

  /** GM: nothing is met there: the party goes on, to what comes next or all the way. */
  async ignore(): Promise<void> {
    const met = this.meeting();
    if (met?.asked && !this.traveling()) {
      await this.meetOrTravel(met.mapId, met.route, met.later);
    }
  }

  /** GM: puts what is met away; while it is asked about, the party stays where it was. */
  leave(): void {
    this.meeting.set(null);
  }

  /** GM: takes everyone to a map for what was met, from which there is a way back to the journey. */
  takeEveryoneToMet(localMapId: string): void {
    const met = this.meeting();
    if (met) {
      this.metOn.set({ mapId: met.mapId, localMapId });
      this.meeting.set(null);
      this.takeEveryone(localMapId);
    }
  }

  /** The map everyone was taken to for something met on the way, and the travel map they came from. */
  private readonly metOn = signal<{ mapId: string; localMapId: string } | null>(null);

  /**
   * The party travels the route, hex by hex, until it is there or halted; then a notice tells so, with Undo. Whether it
   * went all the way.
   */
  private async travelTo(mapId: string, route: Route): Promise<boolean> {
    const of = route.hexes.length;
    this.halted = false;
    this.traveling.set({ hexes: 0, of });
    this.picked.set(null);
    try {
      let journey = await this.commands.start(mapId, route.hexes, route.way);
      while (!journey.over) {
        this.traveling.set({ hexes: journey.hexes, of });
        await this.pause(Math.min(PAUSE_MS, JOURNEY_MS / of));
        journey = this.halted
          ? await this.commands.halt(mapId, journey.id)
          : await this.commands.on(mapId, journey.id);
      }
      if (!this.gone) {
        this.undo.traveled(mapId, journey.id, traveledText(journey));
      }
      return journey.hexes === of;
    } catch (e) {
      if (!this.gone) {
        this.notices.error(errorText(e, 'The party could not travel on.'));
      }
      return false;
    } finally {
      this.traveling.set(null);
    }
  }

  /** GM: the party goes no further than the hex it is in. */
  halt(): void {
    this.halted = true;
    this.wake();
  }

  private pause(ms: number): Promise<void> {
    return this.halted
      ? Promise.resolve()
      : new Promise((resolve) => {
          const timer = setTimeout(resolve, ms);
          this.wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
  }

  // What the players suggest.

  readonly suggestions = computed<SuggestedWay[]>(() => {
    const from = this.from();
    const participants = this.store.board()?.participants ?? [];
    return (this.travel()?.suggestions ?? []).flatMap((suggestion) => {
      const by = participants.find((p) => p.id === suggestion.participantId);
      return by && from !== null
        ? [
            {
              ...suggestion,
              name: by.displayName,
              color: pingColor(by.id, by.role),
              route: this.land()?.along(suggestion.way, from, suggestion.hexes) ?? null,
            },
          ]
        : [];
    });
  });
  readonly mySuggestion = computed(
    () =>
      this.suggestions().find((s) => s.participantId === this.store.me()?.participantId) ?? null,
  );

  /** A player shows everybody the route; the notice takes it away again, as the Travel section may be closed. */
  suggest(route: Route): void {
    this.withMap((mapId) => {
      this.commands.suggest(mapId, route.hexes, route.way);
      this.notices.info('Everybody sees the way you suggest', {
        label: 'Remove my suggestion',
        run: () => this.commands.dismiss(mapId),
      });
    });
    this.picked.set(null);
  }

  /** Takes a suggestion away: the viewer's own (null), or for the GM a player's. */
  dismiss(participantId: string | null = null): void {
    this.withMap((mapId) => this.commands.dismiss(mapId, participantId));
  }

  /** Looks at a suggested route: picks the hex it goes to, with its way there. */
  look(suggestion: TravelSuggestion): void {
    this.way.set(suggestion.way);
    this.looking.set(suggestion);
    this.picked.set(suggestion.hexes.at(-1)!);
  }

  /** The ways to draw: those suggested, and the one to the hex picked. */
  readonly ways = computed<readonly ShownWay[]>(() => {
    const from = this.from();
    if (from === null) {
      return [];
    }
    const looked = this.lookedAt();
    const route = this.route();
    return [
      ...this.suggestions()
        .filter((s) => s.participantId !== looked?.participantId || !s.route)
        .map((s) => ({ hexes: [from, ...s.hexes], color: s.color })),
      ...(route
        ? [
            {
              hexes: [from, ...route.hexes],
              color: looked?.route ? looked.color : PICKED_WAY_COLOR,
            },
          ]
        : []),
    ];
  });

  // The party.

  /** The PCs the players control, each character once, by name, wherever they stand; a player's list has their own. */
  readonly party = computed<Token[]>(() => {
    const me = this.store.isGm() ? null : this.store.me()?.participantId;
    const characters = new Map<string, Token>();
    for (const token of (this.store.board()?.maps ?? []).flatMap((map) => map.tokens)) {
      const { ownerParticipantId: owner } = token;
      if (token.type === 'PC' && owner && (!me || owner === me) && !characters.has(whose(token))) {
        characters.set(whose(token), token);
      }
    }
    return [...characters.values()].sort((a, b) => a.label.localeCompare(b.label));
  });

  // To a site's own map, and back.

  /**
   * GM: takes everyone to a site's map: it is shown to the players, their view goes there, to the PCs there or where
   * new ones arrive, and a notice tells which of the party are not on it, with a button that adds them.
   */
  takeEveryone(mapId: string): void {
    const map = this.mapOf(mapId);
    if (!map) {
      return;
    }
    const there = map.tokens.filter((t) => t.type === 'PC' && t.ownerParticipantId);
    const { pc } = placementAreas(map);
    this.gather(map, there[0] ?? { x: pc.x + pc.width / 2, y: pc.y + pc.height / 2 });
    const missing = this.party().filter((pc) => !there.some((t) => whose(t) === whose(pc)));
    if (missing.length) {
      const names = new Intl.ListFormat('en').format(missing.map((t) => t.label));
      this.notices.info(`${names} ${missing.length === 1 ? 'is' : 'are'} not on ${map.name} yet`, {
        label: missing.length === 1 ? 'Add the PC' : 'Add them',
        run: () => {
          this.store.selectMap(mapId);
          this.tokens.importTokens(missing.map((t) => t.id));
        },
      });
    }
  }

  /** GM: the travel map with a site, or something met on the way, the map shown belongs to, where the party is; null when there is none. */
  readonly journeyMap = computed(() => {
    const here = this.store.activeMapId();
    return this.store.seesAsGm()
      ? ((this.store.board()?.maps ?? []).find(
          (map) =>
            map.travel &&
            map.travel.party.hex !== null &&
            (map.travel.sites.some((site) => site.localMapId === here) ||
              (this.metOn()?.mapId === map.id && this.metOn()?.localMapId === here)),
        ) ?? null)
      : null;
  });

  /** GM: takes everyone back to the travel map, to the party. */
  backToJourney(): void {
    const map = this.journeyMap();
    const party = map && partyPlace(map);
    if (party) {
      this.gather(map, party);
    }
  }

  /** Shows the map to the players and moves everybody's view to a point on it. */
  private gather(map: MapState, at: Point): void {
    if (!map.revealed) {
      this.mapCommands.setMapRevealed(map.id, true);
    }
    this.store.sendToMap('ping', { x: at.x, y: at.y, pull: true }, map.id);
    this.store.selectMap(map.id);
  }

  private mapOf(id: string): MapState | null {
    return this.store.board()?.maps.find((map) => map.id === id) ?? null;
  }

  private withMap(act: (mapId: string) => void): void {
    const map = this.store.activeMap();
    if (map?.travel) {
      act(map.id);
    }
  }
}

/** Whose token it is: tokens of one character on several maps are the same. */
function whose(token: Token): string {
  return token.characterId ?? token.id;
}

/** Where the party stands on a travel map, in board pixels. */
function partyPlace({ travel, gridShape }: MapState): Point | null {
  if (!travel || travel.party.hex === null || !isHexes(gridShape)) {
    return null;
  }
  const grid = new LandGrid(gridShape, travel.columns, travel.rows);
  return hexCenter(grid.shape, grid.hex(travel.party.hex));
}

/** "The party traveled 4 hexes, 10 h · Day 4 · 02:20" */
function traveledText({ hexes, minutes, to }: Journey): string {
  const when = to === null ? '' : ` · ${dayTimeText(to)}`;
  return `The party traveled ${hexCount(hexes)}, ${hoursText(minutes)}${when}`;
}

/** A moment as "Day 4 · 02:20 (night)". */
function momentText(moment: number): string {
  return dayTimeText(moment) + (isNight(moment) ? ' (night)' : '');
}

/** Whether ways over the two take as long, so that they need not be looked for again. */
function sameGround(a: TravelMap | null, b: TravelMap | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.columns === b.columns &&
      a.rows === b.rows &&
      a.terrain === b.terrain &&
      a.vegetation === b.vegetation &&
      a.altitude === b.altitude &&
      a.lines === b.lines &&
      a.explored === b.explored &&
      a.rules === b.rules &&
      a.times === b.times)
  );
}
