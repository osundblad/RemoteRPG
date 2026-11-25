import {
  Floor,
  FogUpdate,
  Glow,
  MapInfo,
  MapObject,
  MapState,
  Note,
  Stroke,
  Token,
  Wall,
} from './board';
import { Roll } from './rolls';
import { Participant, SessionSettings } from './session';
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
}

export type BoardEventType =
  | 'TOKEN_ADDED'
  | 'TOKEN_MOVED'
  | 'TOKEN_UPDATED'
  | 'TOKEN_REMOVED'
  | 'STROKE_ADDED'
  | 'STROKE_ERASED'
  | 'STROKE_SPLIT'
  | 'STROKES_CLEARED'
  | 'PLAYER_STROKES_CLEARED'
  | 'WALL_ADDED'
  | 'WALL_UPDATED'
  | 'WALL_REMOVED'
  | 'NOTE_ADDED'
  | 'NOTE_MOVED'
  | 'NOTE_UPDATED'
  | 'NOTE_REMOVED'
  | 'OBJECT_ADDED'
  | 'OBJECT_MOVED'
  | 'OBJECT_UPDATED'
  | 'OBJECT_REMOVED'
  | 'FLOOR_ADDED'
  | 'FLOOR_UPDATED'
  | 'FLOOR_REMOVED'
  | 'FOG_UPDATED'
  | 'GLOWS_UPDATED'
  | 'MAP_ADDED'
  | 'MAP_IMPORTED'
  | 'MAP_UPDATED'
  | 'MAP_REMOVED'
  | 'SETTINGS_CHANGED'
  | 'SESSION_RENAMED'
  | 'STATES_CHANGED'
  | 'HIT_POINTS_CHANGED'
  | 'STATS_CHANGED'
  | 'SKILLS_CHANGED'
  | 'GEAR_CHANGED'
  | 'SHEET_LAYOUT_CHANGED'
  | 'SHEET_CHANGED'
  | 'PARTICIPANT_JOINED'
  | 'PARTICIPANT_CONNECTED'
  | 'PARTICIPANT_AWAY'
  | 'PARTICIPANT_DISCONNECTED'
  | 'PARTICIPANT_REMOVED'
  | 'PARTICIPANT_UPDATED'
  | 'GM_VIEW_REQUEST'
  | 'GM_VIEW'
  | 'PING'
  | 'ROLLED';

/** Someone pointed at a spot on a map. With {@code pull} (GM only) everybody's view jumps there. */
export interface Ping {
  participantId: string;
  x: number;
  y: number;
  pull: boolean;
}

/** Where the GM is looking: a map and the view onto it, shared with a player who asks to follow. */
export interface GmView {
  mapId: string;
  centerX: number;
  centerY: number;
  scale: number;
}

export interface BoardEvent {
  type: BoardEventType;
  /** The map the event concerns; null for campaign wide events. */
  mapId: string | null;
  token: Token | null;
  tokenId: string | null;
  /** False for in-flight drag updates that the server has not persisted. */
  settled: boolean;
  stroke: Stroke | null;
  strokeId: string | null;
  /** Set for STROKE_SPLIT: what is left of the drawing {@code strokeId}, in its place. */
  strokes?: Stroke[] | null;
  participant: Participant | null;
  /** Set for SETTINGS_CHANGED. */
  settings: SessionSettings | null;
  /** Set for SESSION_RENAMED: the campaign's new name. */
  sessionName?: string | null;
  wall: Wall | null;
  wallId: string | null;
  note: Note | null;
  noteId: string | null;
  fogUpdate: FogUpdate | null;
  /** Set for GLOWS_UPDATED: where the lights of the map shine now. */
  glows?: Glow[] | null;
  /** Set for MAP_ADDED, MAP_UPDATED and MAP_IMPORTED (whose content a new snapshot brings). */
  map: MapInfo | null;
  /** Set for GM_VIEW: where the GM is looking, sent to a player who asked to follow. */
  gmView: GmView | null;
  /** Set for PING. */
  ping?: Ping | null;
  /** Set for ROLLED. */
  roll?: Roll | null;
  /** Set for FLOOR_ADDED and FLOOR_UPDATED. */
  floor?: Floor | null;
  /** Set for FLOOR_REMOVED. */
  floorId?: string | null;
  /** Set for OBJECT_ADDED, OBJECT_MOVED and OBJECT_UPDATED. */
  object?: MapObject | null;
  /** Set for OBJECT_REMOVED. */
  objectId?: string | null;
  /** Set for STATES_CHANGED: the campaign's new list of states. */
  states?: CampaignState[] | null;
  /** Set for HIT_POINTS_CHANGED: the campaign's new hit point settings. */
  hitPoints?: HitPoints | null;
  /** Set for STATS_CHANGED: the campaign's new list of stats. */
  stats?: CampaignStat[] | null;
  /** Set for STATS_CHANGED: how sheets show stats with a temporary modifier. */
  statModifierStyle?: StatModifierStyle | null;
  /** Set for STATS_CHANGED: what every sheet shows worked out from its stats. */
  derivedValues?: DerivedValue[] | null;
  /** Set for STATS_CHANGED: the generator projects whose tables they may roll on, the one highest up first. */
  tablesProjectIds?: string[] | null;
  /** Set for STATS_CHANGED: the campaign's attributes. */
  fields?: SheetField[] | null;
  /** Set for SKILLS_CHANGED: the campaign's new list of skills. */
  skills?: CampaignSkill[] | null;
  /** Set for SKILLS_CHANGED: whether PCs/NPCs collect experience in their skills. */
  trackExperience?: boolean | null;
  /** Set for SHEET_CHANGED, which only the GM and the player controlling the PC get. */
  sheet?: CharacterSheet | null;
  /** Set for GEAR_CHANGED: the campaign's new library of gear. */
  gear?: Gear[] | null;
  /** For SHEET_LAYOUT_CHANGED: how the campaign's sheets are now laid out (null: the default layout). */
  sheetLayout?: SheetLayout | null;
  /** For SHEET_LAYOUT_CHANGED: how the Sheet panel now shows them (null: as the full sheet). */
  sheetPanelLayout?: SheetLayout | null;
}
