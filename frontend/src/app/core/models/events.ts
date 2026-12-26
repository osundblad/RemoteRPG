import { Combat, CombatLogLine, StateEnded } from './combat';
import {
  Floor,
  FogUpdate,
  Glow,
  LightOut,
  MapInfo,
  MapObject,
  MapState,
  Note,
  Stroke,
  Token,
  Wall,
  StairsTaken,
} from './board';
import { Clock } from './clocks';
import { Handout } from './handouts';
import { Resource, Rest } from './resources';
import { Roll } from './rolls';
import { TravelChange, TravelMap } from './travel';
import { SafetyCard, TableSignals } from './table';
import { OwnerOffer, Participant, SessionSettings } from './session';
import {
  CampaignSkill,
  CampaignStat,
  CampaignState,
  CharacterSheet,
  DerivedValue,
  SheetField,
  Gear,
  HitPoints,
  SheetLayout,
  StatModifierStyle,
} from './sheet';

export interface BoardSnapshot {
  sessionId: string;
  sessionName: string;
  joinCode: string | null;
  settings: SessionSettings;
  /** The GM gets every map; players only the revealed ones. */
  maps: MapState[];
  participants: Participant[];
  /** The campaign's list of PC/NPC states. */
  states: CampaignState[];
  hitPoints: HitPoints;
  /** The campaign's list of stats. */
  stats: CampaignStat[];
  /** The campaign's list of skills, with its groups. */
  skills: CampaignSkill[];
  /** PCs/NPCs collect experience in their skills (missing: not). */
  trackExperience?: boolean;
  /** How sheets show stats with a temporary modifier (missing: CHEVRON). */
  statModifierStyle?: StatModifierStyle;
  /** The campaign's library of gear (missing: none). */
  gear?: Gear[];
  /** What every sheet shows worked out from its stats (missing: none). */
  derivedValues?: DerivedValue[];
  /**
   * The generator projects whose tables the derived values may roll on, in order: of tables with the same name the
   * one of the project highest up counts (missing: none).
   */
  tablesProjectIds?: string[];
  /** The campaign's attributes, such as a race (missing: none). */
  fields?: SheetField[];
  /** The campaign's recent rolls the viewer may see, oldest first (missing: none). */
  rolls?: Roll[];
  /** How the campaign's sheets are laid out (null or missing: the default layout). */
  sheetLayout?: SheetLayout | null;
  /** How the Sheet panel on the board shows them (null or missing: as the full sheet). */
  sheetPanelLayout?: SheetLayout | null;
  /**
   * The campaign's handouts the viewer may read, in the order they were made: all of them for the GM, those revealed
   * to them for a player (missing: none).
   */
  handouts?: Handout[];
  /** The resources the campaign's sheets have, in order (missing: none). */
  resources?: Resource[];
  /** The campaign's rests, the shortest first (missing: one called Rest). */
  rests?: Rest[];
  /** Who said they are away, and whose hands are up (missing: nobody). */
  signals?: TableSignals;
  /**
   * The safety cards open: every one no GM got yet for a GM, those played a moment ago for a player (missing: none).
   */
  safetyCards?: SafetyCard[];
  /**
   * The campaign's clocks the viewer may see, in the order they were made: all of them for the GM, the shown ones for
   * a player (missing: none).
   */
  clocks?: Clock[];
  /** GM: since when nothing done in the campaign is saved, once that has been so for a while (null or missing: it is). */
  unsavedSince?: string | null;
  /** The campaign offered to a GM, for its owner and that GM only (null or missing: to nobody). */
  offer?: OwnerOffer | null;
}

/** Whether the game is saved, as the server last told a GM: normally it is, and both are null. */
export interface Saving {
  /** Since when nothing done in the campaign is saved; null when it is. */
  readonly unsavedSince: string | null;
  /** When the server said that it is saved again, after it was not; null when it did not, or is not since. */
  readonly savedAgainAt: string | null;
}

/** Someone pointed at a spot on a map. With {@code pull} (GM only) everybody's view jumps there. */
export interface Ping {
  participantId: string;
  x: number;
  y: number;
  pull: boolean;
}

/**
 * A measure with the ruler, from where it starts to where it ends now, in board pixels; without the points (all null)
 * it is taken away. {@code ended} once the measurer let go; {@code shown} when everybody sees it (a player's always, a
 * game master's once shown). {@code fromElevation} and {@code toElevation} are how high its ends are above the ground,
 * in squares, as the measurer counted them (missing: the ground).
 */
export interface Measure {
  participantId: string;
  fromX: number | null;
  fromY: number | null;
  toX: number | null;
  toY: number | null;
  ended: boolean;
  shown: boolean;
  fromElevation?: number;
  toElevation?: number;
}

/** The shapes of an area template: a circle, a cone, a square and a line area a square wide. */
export type TemplateShape = 'LINE_OF_FIRE' | 'CIRCLE' | 'CONE' | 'SQUARE' | 'LINE';

/**
 * Somebody's area template on a map: its shape, where it starts (board pixels), the footprint it starts from (the
 * token's squares across and id; null for a point), the point it points or reaches toward, and its radius, length or
 * side in squares. Without a shape (all the rest null) it is taken away; {@code clearedBy} then names the game master
 * who took away another's. {@code ended} once the placer let go of it; {@code shown} when everybody sees it (a
 * player's always, a game master's once shown). {@code originElevation} and {@code towardElevation} are how high its
 * start and the point it reaches toward are above the ground, in squares, as its placer counted them (missing: the
 * ground).
 */
export interface AreaTemplate {
  participantId: string;
  shape: TemplateShape | null;
  originX: number | null;
  originY: number | null;
  originSize: number | null;
  originTokenId: string | null;
  towardX: number | null;
  towardY: number | null;
  size: number | null;
  ended: boolean;
  shown: boolean;
  clearedBy?: string | null;
  originElevation?: number;
  towardElevation?: number;
}

/** An area template as its placer sends it: see {@link AreaTemplate}. */
export interface PlacedTemplate {
  shape: TemplateShape;
  originX: number;
  originY: number;
  originSize: number | null;
  originTokenId: string | null;
  towardX: number;
  towardY: number;
  size: number;
  /** How high its start and its line of fire's target are above the ground, in squares; missing: on it. */
  originElevation?: number;
  towardElevation?: number;
}

/** Where the GM is looking: a map and the view onto it, shared with a player who asks to follow. */
export interface GmView {
  mapId: string;
  centerX: number;
  centerY: number;
  scale: number;
}

/**
 * What every event has: its type, the map it concerns (null for campaign wide events) and whether it is settled
 * (false for the steps of a drag, which the server has not stored).
 */
interface EventOf<T extends string> {
  type: T;
  mapId: string | null;
  settled: boolean;
}

/** An event on one map. */
interface MapEventOf<T extends string> extends EventOf<T> {
  mapId: string;
}

/** A token was added, moved or changed: as it is now. */
export interface TokenEvent extends MapEventOf<'TOKEN_ADDED' | 'TOKEN_MOVED' | 'TOKEN_UPDATED'> {
  token: Token;
  /** A step of a player's drag under way: the waypoints it goes by, in order; null or missing for none. */
  waypoints?: { x: number; y: number }[] | null;
  /** A token that took stairs; null or missing for one that moved. */
  stairs?: StairsTaken | null;
}

export interface TokenRemoved extends MapEventOf<'TOKEN_REMOVED'> {
  tokenId: string;
}

/** A drawing was made, or changed (moved, turned, another color or width): it replaces the one with its id. */
export interface StrokeAdded extends MapEventOf<'STROKE_ADDED' | 'STROKE_UPDATED'> {
  stroke: Stroke;
}

export interface StrokeErased extends MapEventOf<'STROKE_ERASED'> {
  strokeId: string;
}

/** The drawing {@code strokeId} was erased in part: {@code strokes}, what is left of it (may be none), replace it. */
export interface StrokeSplit extends MapEventOf<'STROKE_SPLIT'> {
  strokeId: string;
  strokes: Stroke[];
}

/** Every drawing of the map, or every one players drew, was cleared. */
export type StrokesCleared = MapEventOf<'STROKES_CLEARED' | 'PLAYER_STROKES_CLEARED'>;

export interface WallEvent extends MapEventOf<'WALL_ADDED' | 'WALL_UPDATED'> {
  wall: Wall;
}

export interface WallRemoved extends MapEventOf<'WALL_REMOVED'> {
  wallId: string;
}

export interface NoteEvent extends MapEventOf<'NOTE_ADDED' | 'NOTE_MOVED' | 'NOTE_UPDATED'> {
  note: Note;
}

export interface NoteRemoved extends MapEventOf<'NOTE_REMOVED'> {
  noteId: string;
}

export interface ObjectEvent extends MapEventOf<
  'OBJECT_ADDED' | 'OBJECT_MOVED' | 'OBJECT_UPDATED'
> {
  object: MapObject;
  /** For the GM: the tags stairs came without, as others on the map have them; null or missing for none. */
  takenTags?: string[] | null;
}

export interface ObjectRemoved extends MapEventOf<'OBJECT_REMOVED'> {
  objectId: string;
}

export interface FloorEvent extends MapEventOf<'FLOOR_ADDED' | 'FLOOR_UPDATED'> {
  floor: Floor;
}

export interface FloorRemoved extends MapEventOf<'FLOOR_REMOVED'> {
  floorId: string;
}

export interface FogUpdated extends MapEventOf<'FOG_UPDATED'> {
  fogUpdate: FogUpdate;
}

/** Where the lights of the map shine now. */
export interface GlowsUpdated extends MapEventOf<'GLOWS_UPDATED'> {
  glows: Glow[];
}

/** A map was added, changed or imported (whose content a new snapshot brings); {@code mapId} is its id. */
export interface MapInfoEvent extends MapEventOf<'MAP_ADDED' | 'MAP_UPDATED' | 'MAP_IMPORTED'> {
  map: MapInfo;
  /** What is on a new travel map; missing for another. */
  travel?: TravelMap;
}

/** A map was deleted, or (for the players) hidden. */
export type MapRemoved = MapEventOf<'MAP_REMOVED'>;

export interface SettingsChanged extends EventOf<'SETTINGS_CHANGED'> {
  settings: SessionSettings;
}

/** The campaign got a new name. */
export interface SessionRenamed extends EventOf<'SESSION_RENAMED'> {
  sessionName: string;
}

/** The campaign's new list of states. */
export interface StatesChanged extends EventOf<'STATES_CHANGED'> {
  states: CampaignState[];
}

/** The campaign's new hit point settings. */
export interface HitPointsChanged extends EventOf<'HIT_POINTS_CHANGED'> {
  hitPoints: HitPoints;
}

/**
 * The campaign's new list of stats, and what goes with them; what goes with them came later, and when missing stays as
 * it was.
 */
export interface StatsChanged extends EventOf<'STATS_CHANGED'> {
  stats: CampaignStat[];
  /** How sheets show stats with a temporary modifier. */
  statModifierStyle?: StatModifierStyle;
  /** What every sheet shows worked out from its stats. */
  derivedValues?: DerivedValue[];
  /** The generator projects whose tables they may roll on, the one highest up first. */
  tablesProjectIds?: string[];
  /** The campaign's attributes. */
  fields?: SheetField[];
}

/** The campaign's new list of skills. */
export interface SkillsChanged extends EventOf<'SKILLS_CHANGED'> {
  skills: CampaignSkill[];
  /** Whether PCs/NPCs collect experience in their skills (missing: as it was). */
  trackExperience?: boolean;
}

/** The campaign's new list of resources and rests. */
export interface ResourcesChanged extends EventOf<'RESOURCES_CHANGED'> {
  resources: Resource[];
  rests: Rest[];
}

/** The campaign's new library of gear. */
export interface GearChanged extends EventOf<'GEAR_CHANGED'> {
  gear: Gear[];
}

export interface SheetLayoutChanged extends EventOf<'SHEET_LAYOUT_CHANGED'> {
  /** How the campaign's sheets are now laid out (null or missing: the default layout). */
  sheetLayout?: SheetLayout | null;
  /** How the Sheet panel now shows them (null or missing: as the full sheet). */
  sheetPanelLayout?: SheetLayout | null;
}

/** A character's sheet changed; only the GM and the player controlling the PC get it. */
export interface SheetChanged extends EventOf<'SHEET_CHANGED'> {
  sheet: CharacterSheet;
}

/** Someone joined, came and went, changed or was removed (and, for the GMs, that they left themselves). */
export interface ParticipantEvent extends EventOf<
  | 'PARTICIPANT_JOINED'
  | 'PARTICIPANT_CONNECTED'
  | 'PARTICIPANT_DISCONNECTED'
  | 'PARTICIPANT_REMOVED'
  | 'PARTICIPANT_LEFT'
  | 'PARTICIPANT_UPDATED'
> {
  participant: Participant;
}

/** Who said they are away, and whose hands are up, changed: it comes whole. */
export interface SignalsChanged extends EventOf<'SIGNALS_CHANGED'> {
  signals: TableSignals;
}

/** The campaign is offered to a GM, or no longer (no offer): sent only to its owner and that GM. */
export interface OwnerOfferChanged extends EventOf<'OWNER_OFFER'> {
  offer?: OwnerOffer | null;
}

/** Somebody played the safety card (or played the one shown again), or a GM got it. Never says who played it. */
export interface SafetyCardEvent extends EventOf<'SAFETY_CARD' | 'SAFETY_CARD_DONE'> {
  safetyCard: SafetyCard;
}

/** Asks the GM where they are looking (sent only to the GM). */
export type GmViewRequest = EventOf<'GM_VIEW_REQUEST'>;

/** GM: the campaign's Discord channel was connected, disconnected or changed, or stopped taking messages. */
export type DiscordChanged = EventOf<'DISCORD_CHANGED'>;

/** The campaign's planned sessions changed: what shows them asks for them again. */
export type ScheduleChanged = EventOf<'SCHEDULE_CHANGED'>;
/** GM: what was done in the campaign since {@code unsavedSince} is not saved, or (missing) all of it is again. */
export interface SavingChanged extends EventOf<'SAVING_CHANGED'> {
  unsavedSince?: string | null;
}
/** Rolls or fights of the campaign's logs were deleted or put back: the dice log and past sessions are asked for again. */
export type LogsChanged = EventOf<'LOGS_CHANGED'>;

/** Where the GM is looking, sent to a player who asked to follow. */
export interface GmViewEvent extends MapEventOf<'GM_VIEW'> {
  gmView: GmView;
}

export interface PingEvent extends MapEventOf<'PING'> {
  ping: Ping;
}

/** Someone measures with the ruler on a map, or took their measure away. */
export interface MeasureEvent extends MapEventOf<'MEASURED'> {
  measure: Measure;
}

/** Someone places an area template on a map, or one was taken away. */
export interface TemplateEvent extends MapEventOf<'TEMPLATE_PLACED'> {
  template: AreaTemplate;
}

/**
 * A handout made or changed, or opened on the players' screens: as it is now. A player gets those they may read,
 * privately; the GM every one.
 */
export interface HandoutEvent extends EventOf<'HANDOUT_UPDATED' | 'HANDOUT_OPENED'> {
  handout: Handout;
}

/** A clock made or changed: as it is now. A player gets only shown ones. */
export interface ClockEvent extends EventOf<'CLOCK_UPDATED'> {
  clock: Clock;
}

/** A clock deleted, or (for a player) hidden from them. */
export interface ClockRemoved extends EventOf<'CLOCK_REMOVED'> {
  clockId: string;
}

/**
 * Lights tokens carried burnt out as the in-game time moved on, on any of the campaign's maps; players hear of their
 * PCs' on maps they know.
 */
export interface LightsOut extends EventOf<'LIGHTS_OUT'> {
  lightsOut: LightOut[];
}

/** A handout deleted, or (for a player) no longer one they may read. */
export interface HandoutRemoved extends EventOf<'HANDOUT_REMOVED'> {
  handoutId: string;
}

export interface Rolled extends EventOf<'ROLLED'> {
  roll: Roll;
}

/** The fight on a map changed, started, or (null) is over: it comes whole. */
export interface CombatUpdated extends MapEventOf<'COMBAT_UPDATED'> {
  combat: Combat | null;
}

/** Lines added to the log of the fight on a map; players get those they may know of. */
export interface CombatLogged extends MapEventOf<'COMBAT_LOGGED'> {
  combatLog: CombatLogLine[];
}

/** States set for a number of turns ran out on tokens of a map; players hear of those they see, unless the turns left are the GM's. */
export interface StatesEnded extends MapEventOf<'STATES_ENDED'> {
  statesEnded: StateEnded[];
}

/** Something on a travel map changed; players are told what they know of it. */
export interface TravelChanged extends MapEventOf<'TRAVEL_CHANGED'> {
  travelChange: TravelChange;
}

/** What changes on one map. */
export type MapContentEvent =
  | TravelChanged
  | TokenEvent
  | TokenRemoved
  | StrokeAdded
  | StrokeErased
  | StrokeSplit
  | StrokesCleared
  | WallEvent
  | WallRemoved
  | NoteEvent
  | NoteRemoved
  | ObjectEvent
  | ObjectRemoved
  | FloorEvent
  | FloorRemoved
  | FogUpdated
  | GlowsUpdated
  | CombatUpdated
  | CombatLogged
  | StatesEnded;

/** What changes in the campaign, outside its maps. */
export type CampaignEvent =
  | SettingsChanged
  | SessionRenamed
  | StatesChanged
  | HitPointsChanged
  | StatsChanged
  | SkillsChanged
  | GearChanged
  | ResourcesChanged
  | SheetLayoutChanged
  | HandoutEvent
  | HandoutRemoved
  | ClockEvent
  | ClockRemoved
  | ParticipantEvent
  | SignalsChanged
  | OwnerOfferChanged;

/**
 * What the server broadcasts on the board topics (and sends privately: sheets, hidden rolls), told apart by its
 * {@code type}: each type has its own fields, all set. The players topic gets a filtered view of the GM's.
 */
export type BoardEvent =
  | MapContentEvent
  | MapInfoEvent
  | MapRemoved
  | CampaignEvent
  | SheetChanged
  | GmViewRequest
  | SafetyCardEvent
  | DiscordChanged
  | ScheduleChanged
  | LogsChanged
  | SavingChanged
  | LightsOut
  | GmViewEvent
  | PingEvent
  | MeasureEvent
  | TemplateEvent
  | Rolled;

export type BoardEventType = BoardEvent['type'];

/**
 * The event of the type, or of one of the types. An intersection rather than Extract, which would miss a variant that
 * several types share (TOKEN_MOVED of TokenEvent, say).
 */
export type BoardEventOf<T extends BoardEventType> = BoardEvent & { type: T };
