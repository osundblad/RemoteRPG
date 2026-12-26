import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import type { BoardTool } from './board-tools';
import {
  AccountDeletionPreview,
  AuthStatus,
  CampaignDeletionPreview,
  SessionInfo,
  SharedCampaigns,
  SignInWay,
  TrashedCampaign,
  UserSettings,
} from './models';

/** Where the browser is sent to start the Google sign-in (a server redirect, not an XHR). */
export const GOOGLE_LOGIN_URL = '/oauth2/authorization/google';
export const DISCORD_LOGIN_URL = '/oauth2/authorization/discord';

/**
 * Telegram's login page for the server's bot. Telegram sends the user back to {@code telegram-login.html} with the
 * signed result in the URL fragment, and that page posts it to the server, with the nonce from
 * {@link AuthApiService#startTelegramSignIn}.
 */
export function telegramLoginUrl(botId: string, origin = location.origin): string {
  const params = new URLSearchParams({
    bot_id: botId,
    origin,
    request_access: 'write',
    return_to: `${origin}/telegram-login.html`,
  });
  return `https://oauth.telegram.org/auth?${params}`;
}

/**
 * REST API of signing in and of the campaign logins of this browser: the account's sign-ins and sign-out, starting,
 * joining and rejoining campaigns, and switching between the campaigns this browser is logged in to.
 */
/**
 * The picture of the campaign of one of the logins (a small copy, its shorter side about {@code size} pixels), for the
 * home page, which is in none of them. The picture's id is in the address so a new picture is fetched at once: the
 * server lets the browser keep a picture for a day.
 */
export function loginPictureUrl(participantId: string, imageId: string, size: number): string {
  return `/api/me/logins/${encodeURIComponent(participantId)}/picture?size=${size}&v=${encodeURIComponent(imageId)}`;
}

/**
 * Where the campaign of one of the logins downloads from as a ZIP archive, for a plain link on the home page: for its
 * owner (see {@link SessionInfo.mayDelete}).
 */
export function loginCampaignUrl(participantId: string): string {
  const id = encodeURIComponent(participantId);
  return `/api/me/logins/${id}/campaign/export?participant=${id}`;
}

/** Where one of the {@link AuthApiService.trash} downloads from, for a last copy before it is deleted for good. */
export function trashedCampaignUrl(participantId: string): string {
  return `${campaignOf(participantId)}/trash-export`;
}

/** The API's address of the campaign of one of the caller's places. */
function campaignOf(participantId: string): string {
  return `/api/me/logins/${encodeURIComponent(participantId)}/campaign`;
}

@Injectable({ providedIn: 'root' })
export class AuthApiService {
  private readonly http = inject(HttpClient);

  /** Whether hosting needs a sign-in and whether the caller may host. */
  authStatus(): Observable<AuthStatus> {
    return this.http.get<AuthStatus>('/api/auth/status');
  }

  /**
   * Starts a sign-in with Telegram on this browser: the nonce the return page must post with Telegram's result, so
   * that only a sign-in started here counts.
   */
  startTelegramSignIn(): Observable<{ nonce: string }> {
    return this.http.post<{ nonce: string }>('/api/auth/telegram/start', null);
  }

  /**
   * Makes the next sign-in on this browser another way to sign in to the account signed in now; or, with
   * {@code again}, the one of the account's with that id once more, which lets it be removed.
   */
  addNextSignIn(again?: string): Observable<void> {
    return this.http.post<void>('/api/auth/link', null, { params: again ? { again } : {} });
  }

  /** The ways the signed-in user signs in, the oldest first. */
  signInWays(): Observable<SignInWay[]> {
    return this.http.get<SignInWay[]>('/api/me/sign-ins');
  }

  /**
   * Removes one of the signed-in user's ways to sign in: every browser signed in with it is signed out, this one too
   * when it is.
   */
  removeSignInWay(id: string): Observable<void> {
    return this.http.delete<void>(`/api/me/sign-ins/${id}`);
  }

  /** Signs this browser out of the account and every campaign it is logged in to. */
  signOut(): Observable<void> {
    return this.http.post<void>('/api/auth/sign-out', null);
  }

  /** What deleting the signed-in user's own account would take with it. */
  accountDeletion(): Observable<AccountDeletionPreview> {
    return this.http.get<AccountDeletionPreview>('/api/me/account');
  }

  /**
   * Deletes the signed-in user's own account and what belongs to it; signs this browser (and every other) out of it
   * and of its campaigns. `shared` is what becomes of their campaigns that others are in, null when there are none.
   */
  deleteAccount(shared: SharedCampaigns | null): Observable<void> {
    return this.http.delete<void>('/api/me/account', { params: shared ? { shared } : {} });
  }

  /** The signed-in user's own settings that follow them to every device (newCampaignTools null while none chosen). */
  userSettings(): Observable<UserSettings> {
    return this.http.get<UserSettings>('/api/me/settings');
  }

  /** Saves the signed-in user's own settings; the server gives them back as stored. */
  saveUserSettings(settings: UserSettings): Observable<UserSettings> {
    return this.http.put<UserSettings>('/api/me/settings', settings);
  }

  /** Changes the signed-in user's own display name; trimmed and checked by the server. */
  setDisplayName(displayName: string): Observable<{ displayName: string }> {
    return this.http.put<{ displayName: string }>('/api/me/display-name', { displayName });
  }

  /**
   * A guest gives their name and the tools their browser keeps for new campaigns (none: the first defaults); a
   * signed-in user's display name and the tools kept with their account are used ({@code displayName} null).
   */
  createSession(
    sessionName: string,
    displayName: string | null,
    tools?: readonly BoardTool[],
  ): Observable<SessionInfo> {
    return this.http.post<SessionInfo>('/api/sessions', {
      sessionName,
      displayName,
      ...(tools ? { tools } : {}),
    });
  }

  /**
   * The name of the campaign a join code is for, shown on the page an invite link opens. Open to anybody; a wrong code
   * (404) counts against guessing as when joining.
   */
  invite(joinCode: string): Observable<{ sessionName: string }> {
    // A query parameter, not part of the path: the server's access log leaves out every "code" parameter.
    return this.http.get<{ sessionName: string }>('/api/sessions/invite', {
      params: { code: joinCode },
    });
  }

  /** With a {@code rejoinKey} the caller becomes the participant it belongs to, if the key is valid. */
  joinSession(
    joinCode: string,
    displayName: string | null,
    rejoinKey: string | null = null,
  ): Observable<SessionInfo> {
    return this.http.post<SessionInfo>('/api/sessions/join', { joinCode, displayName, rejoinKey });
  }

  /**
   * The secret that lets a participant come back as themselves, with the join code so a full link can be built. A
   * participant may ask for their own; the game master may ask for a guest's (someone with an account signs in). A
   * POST: each key is new, and the one before it stops working.
   */
  rejoinKey(
    sessionId: string,
    participantId: string,
  ): Observable<{ rejoinKey: string; joinCode: string }> {
    return this.http.post<{ rejoinKey: string; joinCode: string }>(
      `/api/sessions/${sessionId}/participants/${participantId}/rejoin-key`,
      null,
    );
  }

  me(): Observable<SessionInfo> {
    return this.http.get<SessionInfo>('/api/me');
  }

  /**
   * Every campaign this browser is logged in to, the latest first, then the other campaigns of the signed-in user.
   */
  logins(): Observable<SessionInfo[]> {
    return this.http.get<SessionInfo[]>('/api/me/logins');
  }

  /** Logs this browser in as one of {@link logins}, e.g. a campaign the signed-in user joined on another device. */
  enterLogin(participantId: string, asPlayer = false): Observable<SessionInfo> {
    return this.http.post<SessionInfo>(
      `/api/me/logins/${encodeURIComponent(participantId)}`,
      {},
      { params: { asPlayer } },
    );
  }

  /** Renames the campaign of one of {@link logins} for everybody in it, and returns the name as stored: for its GMs. */
  renameCampaign(participantId: string, name: string): Observable<{ name: string }> {
    return this.http.put<{ name: string }>(`${campaignOf(participantId)}/name`, { name });
  }

  /** What deleting the campaign of one of {@link logins} would take with it. */
  campaignDeletion(participantId: string): Observable<CampaignDeletionPreview> {
    return this.http.get<CampaignDeletionPreview>(`${campaignOf(participantId)}/deletion`);
  }

  /** Moves the campaign of one of {@link logins} to the trash, closing it for everybody in it: for its owner. */
  deleteCampaign(participantId: string): Observable<void> {
    return this.http.delete<void>(campaignOf(participantId));
  }

  /** The caller's deleted campaigns that wait in the trash, the latest deleted first. */
  trash(): Observable<TrashedCampaign[]> {
    return this.http.get<TrashedCampaign[]>('/api/me/trash');
  }

  /** Restores one of the {@link trash}, with everything and everybody in it. */
  restoreCampaign(participantId: string): Observable<void> {
    return this.http.post<void>(`${campaignOf(participantId)}/restore`, null);
  }

  /** Permanently deletes one of the {@link trash}, with everything in it. */
  deleteCampaignForGood(participantId: string): Observable<void> {
    return this.http.delete<void>(`${campaignOf(participantId)}/for-good`);
  }

  /** Moves the campaign of one of {@link logins} out of the way on the caller's home page, or back. */
  archiveCampaign(participantId: string, archived: boolean): Observable<void> {
    return this.http.put<void>(`${campaignOf(participantId)}/archived`, null, {
      params: { archived },
    });
  }

  /** Takes the campaign of one of {@link logins}, which its owner offers the caller: it is theirs from now on. */
  acceptCampaign(participantId: string): Observable<void> {
    return this.http.post<void>(`${campaignOf(participantId)}/offer`, null);
  }

  /** Says no to the campaign offered to the caller. */
  declineCampaign(participantId: string): Observable<void> {
    return this.http.delete<void>(`${campaignOf(participantId)}/offer`);
  }

  /** Leaves the campaign of one of {@link logins} for good: for anybody but its owner. */
  leaveCampaign(participantId: string): Observable<void> {
    return this.http.post<void>(`${campaignOf(participantId)}/leave`, null);
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/logout', null);
  }
}
