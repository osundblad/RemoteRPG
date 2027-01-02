import { Role, SignInProvider } from './session';

/** A campaign summary available to game masters on the administration page. */
export interface AdminSession {
  id: string;
  name: string;
  joinCode: string;
  /** The name of its first GM; null when it has none. */
  gameMaster: string | null;
  participantCount: number;
  mapCount: number;
  imageCount: number;
  createdAt: string;
  /** The email of the user who owns it, or their name marked as no email (see AccessControl.md); null for nobody. */
  ownerEmail: string | null;
  /** When its owner deleted their account and left it (ISO time); null while it has one, or never had. */
  ownerLeftAt: string | null;
  /** Whether the viewer may switch to the campaign: its owner, or a superadmin. */
  canOpen: boolean;
  /** Whether they may download it: those, and any admin one that nobody owns. */
  canDownload: boolean;
}

/** Who an admin can give a campaign to, and what they are told it changes. */
export interface NewOwnerChoices {
  /** The name of its owner now, or null when nobody owns it. */
  owner: string | null;
  /** Whether the owner now stays in it as one of its GMs. */
  ownerStays: boolean;
  /** The admin asking, when they are among the users; else null. */
  you: string | null;
  /** The users it can be given to: of a campaign nobody owns the admin asking first, then those in it. */
  users: NewOwnerChoice[];
}

/** An approved user a campaign can be given to. */
export interface NewOwnerChoice {
  id: string;
  displayName: string;
  /** Null for someone without one, e.g. who signs in only with Telegram. */
  email: string | null;
  methods: SignInProvider[];
  /** When they first signed in (ISO time). */
  createdAt: string;
  /** Their role in the campaign, or null when they are not in it. */
  place: Role | null;
}

/** A deleted campaign in the trash, on the admins' page. */
export interface AdminTrashedCampaign {
  id: string;
  name: string;
  gameMaster: string;
  /** The email (or name) of the user who owns it, or null when nobody does. */
  owner: string | null;
  participants: number;
  /** When it was deleted, and when it goes for good (ISO times). */
  trashedAt: string;
  goneAt: string;
  /** Whether an admin deleted it, rather than its owner. */
  byAdmin: boolean;
}

/** A user on the users page (see AccessControl.md). */
export interface AdminUser {
  id: string;
  /** The name they are shown by: unique, changed by them or an admin. */
  displayName: string;
  /** Null for someone who signs in only with Telegram. */
  email: string | null;
  name: string | null;
  status: UserStatus;
  admin: boolean;
  /** Named in the configuration: cannot be changed on the page. */
  superadmin: boolean;
  createdAt: string;
  lastSignedInAt: string;
  /** The ways they sign in. */
  methods: SignInProvider[];
}

/** Waiting for an admin, approved, or blocked. */
export type UserStatus = 'PENDING' | 'APPROVED' | 'BLOCKED';

/** Where the database backups go: the Google Drive folder that syncs off the server, or a folder on it only. */
export type BackupDestination = 'GOOGLE_DRIVE' | 'LOCAL';

/** The messages the server's bot sends an admin on Telegram, each admin their own. */
export interface AdminMessages {
  /** Whether the server has a bot to send them. */
  bot: boolean;
  /** Whether the admin has Telegram as a way to sign in, so that the bot can write to them. */
  connected: boolean;
  /** Whether they want to be told when the server cannot use its database. */
  outages: boolean;
}

/**
 * What became of a test message: NOT_NOW when Telegram could not be reached or cannot take it now, NO_ANSWER when it
 * was reached but did not answer in time, so that the message may have arrived.
 */
export type TestMessageSent = 'TAKEN' | 'REFUSED' | 'NOT_NOW' | 'NO_ANSWER' | 'NO_BOT';

/** The database backups as superadmins see them (see docs/production.md, "Backups"). */
export interface BackupStatus {
  destination: BackupDestination;
  /** Whether the backup container has looked in within the last few minutes. */
  running: boolean;
  /** Whether it has a Google Drive folder to write to; null before it has run. */
  googleDriveAvailable: boolean | null;
  /** A backup was asked for and has not started yet. */
  requested: boolean;
  seenAt: string | null;
  /** The last backup, or null when there has been none. */
  last: {
    startedAt: string;
    /** Null while it is being made. */
    finishedAt: string | null;
    succeeded: boolean | null;
    destination: BackupDestination | null;
    file: string | null;
    size: number | null;
    message: string | null;
  } | null;
}

/** One of the server's limits, for admins: the value in force, and what it can be set to. A file's size in bytes. */
export interface AdminLimit {
  readonly key: string;
  readonly current: number;
  readonly byDefault: number;
  readonly min: number;
  readonly max: number;
}
