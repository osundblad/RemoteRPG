import { SignInProvider } from './session';

/** A campaign summary available to game masters on the administration page. */
export interface AdminSession {
  id: string;
  name: string;
  joinCode: string;
  gameMaster: string;
  participantCount: number;
  mapCount: number;
  imageCount: number;
  createdAt: string;
  /** The email of the user who owns the campaign (see AccessControl.md), or null when nobody does. */
  ownerEmail: string | null;
  /** Whether the viewer may switch to the campaign and download it: its owner, or a superadmin. */
  canOpen: boolean;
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
