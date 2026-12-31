import type { BoardTool } from '../board-tools';
import { InitiativeRules } from './combat';
import { Distances } from './distances';
import { TestRules } from './rolls';

export type Role = 'GM' | 'PLAYER';

/**
 * How present a participant is, from their heartbeat: CONNECTED while their board pings, DISCONNECTED once it lapses.
 * Whether their tab is in the background is never told.
 */
export type Presence = 'CONNECTED' | 'DISCONNECTED';

export interface SessionInfo {
  sessionId: string;
  sessionName: string;
  /** Only present for the game master. */
  joinCode: string | null;
  participantId: string;
  displayName: string;
  role: Role;
  /**
   * The caller's own secret for coming back as the same participant. Never share it, except via a rejoin link. Only
   * there when it was just made or used: the server keeps only its hash.
   */
  rejoinKey: string | null;
  /** Whether the caller owns the campaign (see AccessControl.md). */
  owner?: boolean;
  /** A GM who entered as a player, and so acts as one. */
  asPlayer?: boolean;
  /**
   * The campaign's picture, which its GM chose, for its row on the home page (null or missing: none); shown through
   * `/api/me/logins/{participantId}/picture`.
   */
  imageId?: string | null;
  /** The name of the campaign's game master, in the list of the user's campaigns (null or missing elsewhere). */
  gmName?: string | null;
  /** Whether the caller may rename the campaign, from the home page's list (missing elsewhere): any GM of it. */
  mayRename?: boolean;
  /**
   * Whether the caller may download the campaign from the home page's list (missing elsewhere), and delete it once an
   * admin has approved their account: its owner.
   */
  mayDelete?: boolean;
  /** Whether the caller may leave the campaign, from the home page's list (missing elsewhere): not its owner. */
  mayLeave?: boolean;
  /** Whether the caller may archive the campaign, from the home page's list (missing elsewhere): their own place. */
  mayArchive?: boolean;
  /** Whether the caller moved the campaign out of the way on their home page, which nobody else is told. */
  archived?: boolean;
  /**
   * Whether the campaign's owner offers it to the caller, who has not answered yet, in the home page's list (missing
   * elsewhere).
   */
  offered?: boolean;
  /**
   * Whether nobody owns the campaign, as its owner left it, in the home page's list (missing elsewhere): an admin of
   * the server can make somebody in it its owner.
   */
  ownerless?: boolean;
}

/** The campaign as its owner offers it to another GM, who has not answered yet: only the two of them get it. */
export interface OwnerOffer {
  /** Who it is offered to. */
  participantId: string;
  /** For them only: they can accept it first once an admin has approved their account. */
  needsApproval: boolean;
}

/** A deleted campaign in the trash, for whoever may delete it: until it goes for good, it can be restored. */
export interface TrashedCampaign {
  /** The caller's place in it. */
  participantId: string;
  name: string;
  /** When it was deleted, and when it goes for good (ISO times). */
  trashedAt: string;
  goneAt: string;
  /** Whether an admin of the server deleted it: then only an admin restores it. */
  byAdmin: boolean;
  /** Whether anybody else is in it. */
  others: boolean;
}

/** What deleting a campaign takes with it, for the dialog that asks to confirm it. */
export interface CampaignDeletionPreview {
  name: string;
  /** Everybody in it but the one asking, and whether each is on its board now: they lose it too. */
  others: { name: string; onBoard: boolean }[];
  /** When its next planned session starts (ISO time), which goes with it; null for none. */
  nextSession: string | null;
}

export interface Participant {
  id: string;
  displayName: string;
  role: Role;
  /** How present the participant is, from their heartbeat (within ~30s, or longer ago). */
  presence: Presence;
  /** Signed in (Google, Discord or Telegram) rather than a guest: only they can be made GMs. */
  account?: boolean;
  /** The user who owns the campaign. */
  owner?: boolean;
  /** An admin or superadmin of the server. */
  admin?: boolean;
}

/**
 * A signed-in user's own settings that follow them to every device, kept with their account (a guest keeps theirs in
 * the browser, see ToolDefaults).
 */
export interface UserSettings {
  /** The tools a campaign they create starts with; null while they have chosen none (the first defaults). */
  newCampaignTools: BoardTool[] | null;
}

/** Whether running a game needs a sign-in, and whether this visitor may. */
export interface AuthStatus {
  /** True when hosting requires a sign-in (the prod gate is on). */
  loginRequired: boolean;
  /** True when this visitor is allowed to create a game. */
  canHost: boolean;
  /** The signed-in user's email, or their name when they have none (signed in only with Telegram). */
  email: string | null;
  /** What the signed-in user may do on the server (see AccessControl.md); null when not signed in. */
  role?: ServerRole | null;
  /** The ways to sign in this server offers. */
  providers?: SignInProvider[];
  /** The ways the signed-in user signs in already; the others are offered to add. Empty when not signed in. */
  signInMethods?: SignInProvider[];
  /** Telegram's id for the server's bot, which opens Telegram's login page; null when Telegram is not offered. */
  telegramBotId?: string | null;
  /** The name the signed-in user is shown by: used, instead of asking, when they create or join a campaign. */
  displayName?: string | null;
  /** The signed-in user's id, by which the admin page knows their own row; null when not signed in. */
  userId?: string | null;
  /**
   * The build the server runs, which ends the home page's account menu: told only to approved users, never to an
   * account waiting for approval nor on a server that needs no sign-in; null otherwise.
   */
  version?: AppVersion | null;
  /** Why this browser is signed out, when it is as the way it was signed in with was removed from the account. */
  removedSignIn?: RemovedSignIn | null;
}

/** The way to sign in that was removed from the account a browser was signed in to, and whether by an admin. */
export interface RemovedSignIn {
  provider: SignInProvider;
  byAdmin: boolean;
}

/** Which build of RemoteRPG the server runs. */
export interface AppVersion {
  /** When it was built, as an instant (ISO 8601). */
  builtAt: string;
  /** The git commit it was built from, "-dirty" after it for a stage build with changes not committed; null for none. */
  commit: string | null;
}

/**
 * What deleting an account takes with it, for the dialog that asks to confirm it: the display name to type, the
 * campaigns owned (deleted with it), the other campaigns (left; the characters stay, the GMs'), and the table projects
 * (deleted).
 */
export interface AccountDeletionPreview {
  displayName: string;
  /** Those they own that nobody else is in: they go with the account. */
  ownedCampaigns: string[];
  /** Those they own that others are in too, of which must be chosen whether they go. */
  sharedCampaigns: SharedCampaign[];
  /** Those they own that are in the trash already, which can no longer be restored then. */
  trashedCampaigns: string[];
  otherCampaigns: string[];
  tableProjects: string[];
}

/** A campaign of somebody whose account is to be deleted, that others are in. */
export interface SharedCampaign {
  name: string;
  /** How many players it has, without them. */
  players: number;
  /** The names of its other game masters: with none, nobody can run it once it is left. */
  gameMasters: string[];
  /** The game master it is offered to, who has not answered yet. */
  offeredTo: string | null;
}

/** What becomes of those campaigns, all alike: they stay with the group, without an owner, or go for everybody. */
export type SharedCampaigns = 'LEAVE' | 'DELETE';

/** A way to sign in (see AccessControl.md). */
export type SignInProvider = 'GOOGLE' | 'DISCORD' | 'TELEGRAM';

/** What each way to sign in is called. */
export const SIGN_IN_LABELS: Readonly<Record<SignInProvider, string>> = {
  GOOGLE: 'Google',
  DISCORD: 'Discord',
  TELEGRAM: 'Telegram',
};

/** How many ways to sign in an account may have at a time; the server refuses more (Users.MOST_WAYS). */
export const MOST_SIGN_IN_WAYS = 5;

/** One of the ways a user signs in, and what removing it would do. */
export interface SignInWay {
  id: string;
  provider: SignInProvider;
  /** The name and email its provider last gave. */
  name: string | null;
  email: string | null;
  /** Whether the provider verified the email: one that is not may be anybody's. */
  emailVerified: boolean;
  addedAt: string;
  /** Whether this browser is signed in with it. */
  current: boolean;
  /**
   * Whether it may be removed: now, only just after signing in with it, not before {@link removableAt}, never as it is
   * the only one, or never as the superadmin role would go with it.
   */
  removal: 'ALLOWED' | 'SIGN_IN_AGAIN' | 'WAIT' | 'LAST' | 'SUPERADMIN';
  /** When the one that has to WAIT may be removed at the earliest; null for the others. */
  removableAt: string | null;
  /** Whether a board is open on a device signed in with it. */
  boardOpen: boolean;
  /** Whether removing it changes the account's email, to {@link emailAfter} (null for none). */
  emailChanges: boolean;
  emailAfter: string | null;
  /** Another way with the same verified email, by which signing in with this one later adds it again. */
  sameEmailAs: SignInProvider | null;
  /** Whether an admin gets no more messages about new accounts and the database once it is removed. */
  endsSignUpMessages: boolean;
}

/** Quotation marks of every kind a name may hold, and characters that look like them. */
const QUOTE =
  '[\\p{Quotation_Mark}\\u02B9-\\u02BF\\u02C8\\u02CA\\u02CB\\u02DD\\u02EE\\u02F4-\\u02F6\\u0384\\u055A\\u055B\\u055D\\u05F3\\u05F4' +
  '\\u07F4\\u07F5\\u1426\\u144A\\u1CD3\\u1FBD\\u1FBF\\u1FFE\\u2032-\\u2037\\u2057\\u275B-\\u2760\\u3003\\uA78B\\uA78C\\uFF40`\\u00A8\\u00B4' +
  '\\u{1F676}-\\u{1F678}]';
/** An accent that stands on no letter, and so looks like a mark of its own; on a letter it is a part of the name. */
const LOOSE_ACCENT = '(?<![\\p{L}\\p{N}][\\u0300-\\u036F]*)[\\u0300-\\u036F]';
/** The mark that voices a Japanese syllable, two small strokes, where it follows none. */
const LOOSE_VOICING = '(?<![\\p{Script=Hiragana}\\p{Script=Katakana}])[\\u3099\\u309B\\uFF9E]';
/** All of these, also as several of them in a row. */
const QUOTES = new RegExp(`(?:${QUOTE}|${LOOSE_ACCENT}|${LOOSE_VOICING})+`, 'gu');

/**
 * A name somebody chose, in quotation marks, of which it holds none itself: so it passes for nothing beside it. Its
 * accents are first put together with their letters.
 */
export function quoted(name: string): string {
  return `"${name.normalize('NFC').replace(QUOTES, "'")}"`;
}

/**
 * The name its provider gave, always said to be a name and in quotation marks, of which it holds none itself: anybody
 * may call themselves what looks like an email.
 */
export function signInWayNamed(way: SignInWay): string | null {
  return way.name && `named ${quoted(way.name)}`;
}

/** Whose a way to sign in is: the email its provider verified, else the name, else the email, said to be not verified. */
export function signInWayWho(way: SignInWay): string | null {
  const verified = way.emailVerified ? way.email : null;
  return verified ?? signInWayNamed(way) ?? (way.email && `${way.email}, not verified`);
}

/** The providers of those offered that the user has none of yet: one of each can be added, while there is room. */
export function missingProviders(
  offered: readonly SignInProvider[],
  ways: readonly SignInWay[],
): SignInProvider[] {
  return offered.filter((provider) => !ways.some((way) => way.provider === provider));
}

/** A way to sign in by name, told from another of the same provider: "Google (olle@example.com)". */
export function signInWayName(way: SignInWay): string {
  const who = signInWayWho(way) ?? `added ${way.addedAt.slice(0, 10)}`;
  return `${SIGN_IN_LABELS[way.provider]} (${who})`;
}

/** A signed-in user waiting for approval, an approved one, an admin, or a superadmin named in configuration. */
export type ServerRole = 'PENDING' | 'USER' | 'ADMIN' | 'SUPERADMIN';

/**
 * Where the GM lets tokens be put down on a map, for everyone: anywhere, on half squares (square centers, corners and
 * edge midpoints) or in the middle of squares.
 */
export type TokenSnap = 'FREE' | 'HALF' | 'GRID';

/**
 * The shape of a map's grid: squares, or hexes as wide as a square across their flat sides, with a flat side at the
 * top (in columns) or a corner at the top (in rows).
 */
export type GridShape = 'SQUARES' | 'HEX_FLAT' | 'HEX_POINTY';

/** GM controlled rules of the whole campaign. Fog of war is configured per map. */
export interface SessionSettings {
  /** Every player may move every PC token, not just their own. */
  playersMoveAnyPc: boolean;
  /** Players may add PC tokens, which are automatically assigned to them. */
  playersAddTokens: boolean;
  /** Players may draw on the board and clear the players' drawings. */
  playersDraw: boolean;
  /** How thick (in world pixels) doors are drawn as rectangles. */
  doorThickness: number;
  /** How thick (in world pixels) medium walls are drawn; missing from an older server: 18. */
  mediumWallThickness?: number;
  /** How thick (in world pixels) thick walls are drawn; missing from an older server: 30. */
  thickWallThickness?: number;
  /**
   * Where tokens may be put down on the maps without a placement of their own (MapState.tokenSnap): the campaign's,
   * from before each map had its own. Nothing changes it any more.
   */
  tokenSnap: TokenSnap;
  /** How the fights decide who acts when; null or missing while the campaign does not use initiative. */
  initiative?: InitiativeRules | null;
  /** How the tests rolled from the sheets are rolled and judged; missing from an older server: the defaults. */
  tests?: TestRules;
  /**
   * How long a square is and how diagonals count, for the ruler and the distance a token moved; missing from an older
   * server: squares of 1.5 m, each diagonal counting one (DEFAULT_DISTANCES).
   */
  distances?: Distances;
  /** The campaign's picture, one of its images, shown on the home page of everybody in it (null or missing: none). */
  campaignImageId?: string | null;
  /**
   * Everybody has the safety card on the board, to ask the table without their name to skip, pause or take back what
   * is happening; missing from an older server: on.
   */
  safetyCard?: boolean;
  /** The campaign's in-game time (missing from an older server: not kept). */
  time?: GameTime;
  /**
   * The GM has paused the players' moves: they change nothing on the maps (move, turn, resize, light or raise a PC,
   * add or remove one, move an object) whatever the rules above say, which come back as they were when the GM lets
   * them move again. Their sheets still work. Missing from an older server: not paused.
   */
  playersFrozen?: boolean;
  /**
   * The sections of the board the campaign has besides those it always has ("Tools on the board", see BoardTool);
   * missing from an older server: every one.
   */
  tools?: BoardTool[];
  /**
   * How many pixels the shorter side of a picture uploaded for a token is made at most: 128, 256 or 512; missing from
   * an older server: 256.
   */
  tokenPictureSize?: number;
}

/**
 * A campaign's in-game time: whether the GM keeps it, what it is now (seconds from Day 1 at 00:00), whether the
 * players see it, and how long a round, a turn outside fights and each rest take, which move it on by themselves.
 */
export interface GameTime {
  /** The GM keeps in-game time: it shows and moves only then. */
  kept: boolean;
  /**
   * The time now, in seconds from Day 1 at 00:00; null until the GM first keeps it, and for the players while they
   * may not see it.
   */
  now: number | null;
  /** The players see the time, and hear when it jumps. */
  playersSee: boolean;
  /** How long a round of a fight takes, in seconds. */
  roundSeconds: number;
  /** How long a turn outside fights takes, in minutes; null when turns do not move the time. */
  turnMinutes: number | null;
  /** How long each rest takes, in minutes, by the rest's name; a rest without one does not move the time. */
  restMinutes: Record<string, number>;
}

export interface ServerError {
  status: number;
  message: string;
  /** A roll was not made, which leaves the board as it was; after any other error it may differ from the server's. */
  rollRefused?: boolean;
  /** The id the client gave that roll; null when it gave none. */
  rollId?: string | null;
  /** One of the server's limits refused it: the page may know an earlier value of that. */
  limit?: boolean;
}

/** A PC, NPC or object added: its id, and where it landed, in board pixels. */
export interface AddedThing {
  id: string;
  x: number;
  y: number;
}

/**
 * What a command to add PCs, NPCs or objects added, told only to the tab that sent it, under the request id it sent
 * with it, so that tab can take them away again to undo adding them.
 */
export interface AddedReply {
  requestId: string;
  things: AddedThing[];
}
