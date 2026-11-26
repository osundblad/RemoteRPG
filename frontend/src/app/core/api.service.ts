import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { tabParticipant } from './tab-login';
import {
  MapState,
  AdminSession,
  AdminUser,
  AuthStatus,
  BackupDestination,
  BackupStatus,
  BoardSnapshot,
  CampaignSkill,
  CampaignStat,
  CampaignState,
  CharacterSheet,
  Gear,
  HitPoints,
  ImageImportResult,
  ImageInfo,
  LibraryImage,
  LibraryLabel,
  LibraryPage,
  ImageType,
  SessionInfo,
  UserStatus,
  SheetInput,
  StatModifierStyle,
  DerivedValue,
  SheetField,
  SheetLayoutSource,
  SheetLayouts,
  VttDocument,
  VttImported,
  VttImportOptions,
} from './models';

/** Where the browser is sent to start the Google sign-in (a server redirect, not an XHR). */
export const GOOGLE_LOGIN_URL = '/oauth2/authorization/google';
export const DISCORD_LOGIN_URL = '/oauth2/authorization/discord';

/**
 * Telegram's login page for the server's bot. Telegram sends the user back to {@code telegram-login.html} with the
 * signed result in the URL fragment, and that page posts it to the server, with the nonce from
 * {@link ApiService#startTelegramSignIn}.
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

/** Pixels asked for list thumbnails shown at 2.5rem (40 CSS pixels), sharp on high density screens too. */
export const THUMBNAIL_SIZE = 128;

function sizeQuery(size: number | undefined): string {
  return size ? `?size=${size}` : '';
}

/**
 * The query of a URL the browser fetches by itself (an image's src, the map picture), which carries no request
 * header: the size, if any, and the tab's campaign login (see tab-login.ts), so the server answers for this tab's
 * campaign also when the browser's other tabs are in other campaigns.
 */
function tabQuery(size: number | undefined): string {
  const params = new URLSearchParams();
  if (size) {
    params.set('size', String(size));
  }
  const participantId = tabParticipant();
  if (participantId) {
    params.set('participant', participantId);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** REST API. The XSRF cookie/header handshake with Spring Security is handled by HttpClient itself. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  /** Whether hosting needs a Google sign-in and whether the caller may host. */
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

  /** Makes the next sign-in on this browser another way to sign in to the account signed in now. */
  addNextSignIn(): Observable<void> {
    return this.http.post<void>('/api/auth/link', null);
  }

  /** Signs this browser out of the account and every campaign it is logged in to. */
  signOut(): Observable<void> {
    return this.http.post<void>('/api/auth/sign-out', null);
  }

  /** A guest gives their name; a signed-in user's display name is used ({@code displayName} null). */
  createSession(sessionName: string, displayName: string | null): Observable<SessionInfo> {
    return this.http.post<SessionInfo>('/api/sessions', { sessionName, displayName });
  }

  /**
   * The name of the campaign a join code is for, shown on the page an invite link opens. Open to anybody; a wrong code
   * (404) counts against guessing as when joining.
   */
  invite(joinCode: string): Observable<{ sessionName: string }> {
    return this.http.get<{ sessionName: string }>(
      `/api/sessions/invite/${encodeURIComponent(joinCode)}`,
    );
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
   * participant may ask for their own; the game master may ask for a guest's (someone with an account signs in).
   */
  rejoinKey(
    sessionId: string,
    participantId: string,
  ): Observable<{ rejoinKey: string; joinCode: string }> {
    return this.http.get<{ rejoinKey: string; joinCode: string }>(
      `/api/sessions/${sessionId}/participants/${participantId}/rejoin-key`,
    );
  }

  me(): Observable<SessionInfo> {
    return this.http.get<SessionInfo>('/api/me');
  }

  /**
   * Every campaign this browser is logged in to, the latest first, then the other campaigns of the user signed in
   * with Google.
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

  /** GM: adds a user who has signed in, by email, as a player. */
  addMember(sessionId: string, email: string): Observable<void> {
    return this.http.post<void>(`/api/sessions/${sessionId}/members`, { email });
  }

  /** GM: a new join code; the old one no longer lets anyone join. */
  newJoinCode(sessionId: string): Observable<{ joinCode: string }> {
    return this.http.post<{ joinCode: string }>(`/api/sessions/${sessionId}/join-code`, {});
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/logout', null);
  }

  /** Every campaign in the installation. The server permits game masters only. */
  adminSessions(): Observable<AdminSession[]> {
    return this.http.get<AdminSession[]>('/api/admin/sessions');
  }

  /** Admin: gives the campaign to the approved user with the email. */
  setCampaignOwner(sessionId: string, email: string): Observable<void> {
    return this.http.put<void>(`/api/admin/sessions/${sessionId}/owner`, { email });
  }

  /** Changes the signed-in user's own display name; trimmed and checked by the server. */
  setDisplayName(displayName: string): Observable<{ displayName: string }> {
    return this.http.put<{ displayName: string }>('/api/me/display-name', { displayName });
  }

  /** Every user, those waiting for approval first; admins only. */
  adminUsers(): Observable<AdminUser[]> {
    return this.http.get<AdminUser[]>('/api/admin/users');
  }

  /** Admin: approves, blocks or unblocks a user; a superadmin also makes or unmakes admins. */
  updateUser(
    userId: string,
    change: { status?: UserStatus; admin?: boolean; displayName?: string },
  ): Observable<AdminUser> {
    return this.http.patch<AdminUser>(`/api/admin/users/${userId}`, change);
  }

  /** Superadmin: where the database backups go and how the last one went. */
  backupStatus(): Observable<BackupStatus> {
    return this.http.get<BackupStatus>('/api/admin/backup');
  }

  /** Superadmin: sends the database backups to the destination from now on. */
  setBackupDestination(destination: BackupDestination): Observable<BackupStatus> {
    return this.http.put<BackupStatus>('/api/admin/backup/destination', { destination });
  }

  /** Superadmin: asks for a database backup now, besides the nightly one. */
  backUpNow(): Observable<BackupStatus> {
    return this.http.post<BackupStatus>('/api/admin/backup/now', null);
  }

  /** Permanently removes a campaign and everything belonging to it. */
  deleteAdminSession(sessionId: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/sessions/${sessionId}`);
  }

  /**
   * Switches this browser to the campaign as its game master, for its owner or a superadmin; nothing about that game
   * master changes.
   */
  adminEnter(sessionId: string): Observable<SessionInfo> {
    return this.http.post<SessionInfo>(`/api/admin/sessions/${sessionId}/enter`, null);
  }

  /**
   * Downloads a campaign as a ZIP archive, for a plain link (which carries no header, so it names the tab's login). The
   * server permits game masters only.
   */
  exportSessionUrl(sessionId: string): string {
    return `/api/admin/sessions/${sessionId}/export${tabQuery(undefined)}`;
  }

  /**
   * Creates a new campaign from an exported archive, with the caller as its game master. The result is the caller's
   * identity in the new campaign, so they can enter it with its join code and rejoin key.
   */
  importSession(file: File): Observable<SessionInfo> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<SessionInfo>('/api/admin/sessions/import', body);
  }

  /** Every image of a campaign, for the admin page. The server permits game masters only. */
  adminSessionImages(sessionId: string): Observable<ImageInfo[]> {
    return this.http.get<ImageInfo[]>(`/api/admin/sessions/${sessionId}/images`);
  }

  /**
   * Adds every image in a ZIP archive to a campaign; the folders inside the archive become the images' folders. The
   * server permits game masters only.
   */
  importImages(
    sessionId: string,
    file: File,
    type: ImageType = 'TOKEN',
  ): Observable<ImageImportResult> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<ImageImportResult>(
      `/api/admin/sessions/${sessionId}/images/import?type=${type}`,
      body,
    );
  }

  /** Renames a stored image. The server permits game masters only. */
  renameImage(sessionId: string, imageId: string, name: string): Observable<ImageInfo> {
    return this.http.patch<ImageInfo>(`/api/admin/sessions/${sessionId}/images/${imageId}`, {
      name,
    });
  }

  /** The bytes of any campaign's image, for the admin page previews. The server permits game masters only. */
  adminImageUrl(sessionId: string, imageId: string, size?: number): string {
    return `/api/admin/sessions/${sessionId}/images/${imageId}/data${tabQuery(size)}`;
  }

  /** Whether the caller may change the image library (an admin; without the sign-in gate any game master). */
  libraryAccess(): Observable<{ canEdit: boolean }> {
    return this.http.get<{ canEdit: boolean }>('/api/library');
  }

  /** Library images whose name contains {@code name} and that carry every one of {@code labelIds}, newest first. */
  libraryImages(name: string, labelIds: readonly string[], page = 0): Observable<LibraryPage> {
    let params = new HttpParams().set('page', page);
    if (name.trim()) {
      params = params.set('name', name.trim());
    }
    for (const id of labelIds) {
      params = params.append('label', id);
    }
    return this.http.get<LibraryPage>('/api/library/images', { params });
  }

  /** A library image's bytes, or with {@code size} a small copy for lists. */
  libraryImageUrl(imageId: string, size?: number): string {
    return `/api/library/images/${imageId}${sizeQuery(size)}`;
  }

  libraryLabels(): Observable<LibraryLabel[]> {
    return this.http.get<LibraryLabel[]>('/api/library/labels');
  }

  /** Adds a picture to the library, named after its file, with the given labels. Admins only. */
  uploadLibraryImage(file: File, labelIds: readonly string[]): Observable<LibraryImage> {
    const body = new FormData();
    body.append('file', file);
    for (const id of labelIds) {
      body.append('label', id);
    }
    return this.http.post<LibraryImage>('/api/library/images', body);
  }

  renameLibraryImage(imageId: string, name: string): Observable<LibraryImage> {
    return this.http.patch<LibraryImage>(`/api/library/images/${imageId}`, { name });
  }

  deleteLibraryImage(imageId: string): Observable<void> {
    return this.http.delete<void>(`/api/library/images/${imageId}`);
  }

  addLibraryLabel(imageId: string, labelId: string): Observable<LibraryImage> {
    return this.http.put<LibraryImage>(`/api/library/images/${imageId}/labels/${labelId}`, null);
  }

  removeLibraryLabel(imageId: string, labelId: string): Observable<LibraryImage> {
    return this.http.delete<LibraryImage>(`/api/library/images/${imageId}/labels/${labelId}`);
  }

  createLabel(name: string): Observable<LibraryLabel> {
    return this.http.post<LibraryLabel>('/api/library/labels', { name });
  }

  /** Deletes the labels no picture carries; answers how many went. Admins only. */
  deleteUnusedLabels(): Observable<number> {
    return this.http.delete<number>('/api/library/labels/unused');
  }

  renameLabel(labelId: string, name: string): Observable<LibraryLabel> {
    return this.http.patch<LibraryLabel>(`/api/library/labels/${labelId}`, { name });
  }

  deleteLabel(labelId: string): Observable<void> {
    return this.http.delete<void>(`/api/library/labels/${labelId}`);
  }

  /** The campaign's copy of a library image for this use, made the first time: the image id to use. */
  useLibraryImage(
    sessionId: string,
    libraryImageId: string,
    type: ImageType,
  ): Observable<{ imageId: string }> {
    return this.http.post<{ imageId: string }>(`/api/sessions/${sessionId}/images/from-library`, {
      libraryImageId,
      type,
    });
  }

  /** The campaign's images of one type, for choosing an existing background for a map or a picture for a token. */
  sessionImages(sessionId: string, type: ImageType): Observable<ImageInfo[]> {
    return this.http.get<ImageInfo[]>(`/api/sessions/${sessionId}/images?type=${type}`);
  }

  /**
   * GM only: a map as the players would get it with one more PC at (x, y), for the player view's preview PC.
   * Nothing is saved.
   */
  previewMap(sessionId: string, mapId: string, x: number, y: number): Observable<MapState> {
    return this.http.get<MapState>(`/api/sessions/${sessionId}/maps/${mapId}/preview`, {
      params: { x: String(Math.round(x)), y: String(Math.round(y)) },
    });
  }

  /**
   * The board; with {@code asPlayers} the GM gets exactly what the players get, and the map {@code besides} as they
   * would get it if it is hidden from them.
   */
  board(
    sessionId: string,
    asPlayers = false,
    besides: string | null = null,
  ): Observable<BoardSnapshot> {
    return this.http.get<BoardSnapshot>(`/api/sessions/${sessionId}/board`, {
      params: asPlayers ? { view: 'players', ...(besides ? { map: besides } : {}) } : {},
    });
  }

  uploadImage(
    sessionId: string,
    file: File,
    type: ImageType = 'TOKEN',
  ): Observable<{ imageId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ imageId: string }>(
      `/api/sessions/${sessionId}/images?type=${type}`,
      body,
    );
  }

  /** GM: the campaign's picture of a floor texture of the app's own ({@code builtin}): the one it has, or else this. */
  uploadFloorTexture(
    sessionId: string,
    file: File,
    builtin: string,
  ): Observable<{ imageId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ imageId: string }>(
      `/api/sessions/${sessionId}/images/floor-texture`,
      body,
      { params: { builtin } },
    );
  }

  /** GM only: deletes one of the campaign's own floor textures; refused while a floor has it. */
  deleteFloorTexture(sessionId: string, imageId: string): Observable<void> {
    return this.http.delete<void>(`/api/sessions/${sessionId}/floor-textures/${imageId}`);
  }

  /**
   * GM: imports an objects zip from the object generator page onto the map, the objects placed hidden around
   * ({@code x}, {@code y}) in board pixels, or from there as their top left corner ({@code fromCorner}). Returns how
   * many were added; they arrive over the board's connection.
   */
  importObjects(
    sessionId: string,
    mapId: string,
    file: File,
    x: number,
    y: number,
    fromCorner = false,
  ): Observable<{ added: number }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ added: number }>(
      `/api/sessions/${sessionId}/maps/${mapId}/objects/import`,
      body,
      {
        params: {
          x: String(Math.round(x)),
          y: String(Math.round(y)),
          ...(fromCorner ? { fromCorner: 'true' } : {}),
        },
      },
    );
  }

  /**
   * GM: makes the map what a Universal VTT file (dd2vtt, or a zip with one) holds: its picture, size, walls and doors.
   * They arrive over the board's connection; the answer says how much there was.
   */
  importVtt(
    sessionId: string,
    mapId: string,
    file: File,
    options: VttImportOptions & { undoId?: string },
  ): Observable<VttImported> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<VttImported>(
      `/api/sessions/${sessionId}/maps/${mapId}/vtt/import`,
      body,
      { params: { ...options } },
    );
  }

  /** GM: the map as a file of our own, with the NPCs and PCs on it (without their sheets) as asked for. */
  exportMap(sessionId: string, mapId: string, npcs: boolean, pcs: boolean): Observable<Blob> {
    return this.http.get(`/api/sessions/${sessionId}/maps/${mapId}/export`, {
      params: { npcs, pcs },
      responseType: 'blob',
    });
  }

  /** GM: the map for a Universal VTT file, with what belongs to hidden objects as asked for. */
  exportVtt(sessionId: string, mapId: string, hidden: boolean): Observable<VttDocument> {
    return this.http.get<VttDocument>(`/api/sessions/${sessionId}/maps/${mapId}/vtt/export`, {
      params: { hidden },
    });
  }

  /** GM: adds the map of a file of our own to the campaign, hidden from the players. */
  importMap(sessionId: string, file: File): Observable<{ mapId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ mapId: string }>(`/api/sessions/${sessionId}/maps/import`, body);
  }

  setMapImage(
    sessionId: string,
    mapId: string,
    imageId: string,
    width: number,
    height: number,
  ): Observable<void> {
    return this.http.put<void>(`/api/sessions/${sessionId}/maps/${mapId}/image`, {
      imageId,
      width,
      height,
    });
  }

  /** GM: renames the campaign and returns the name as stored. */
  renameSession(sessionId: string, name: string): Observable<{ name: string }> {
    return this.http.put<{ name: string }>(`/api/sessions/${sessionId}/name`, { name });
  }

  /** GM: saves the campaign's whole list of PC/NPC states, in order, and returns it as stored. */
  saveCampaignStates(sessionId: string, states: CampaignState[]): Observable<CampaignState[]> {
    return this.http.put<CampaignState[]>(`/api/sessions/${sessionId}/states`, { states });
  }

  saveHitPoints(sessionId: string, hitPoints: HitPoints): Observable<HitPoints> {
    return this.http.put<HitPoints>(`/api/sessions/${sessionId}/hit-points`, hitPoints);
  }

  /** GM: the campaign's stats, with how many sheets have a value for each, by stat id. */
  campaignStats(
    sessionId: string,
  ): Observable<{ stats: CampaignStat[]; sheetCounts: Record<string, number> }> {
    return this.http.get<{ stats: CampaignStat[]; sheetCounts: Record<string, number> }>(
      `/api/sessions/${sessionId}/stats`,
    );
  }

  /**
   * GM: saves the campaign's whole list of stats, in order, and returns it as stored. {@code statModifierStyle}
   * undefined leaves it as it is, {@code derivedValues} undefined them and the tables projects they roll on
   * ({@code tablesProjectIds}, in order, saved with them), and {@code fields} undefined the attributes.
   */
  saveCampaignStats(
    sessionId: string,
    stats: CampaignStat[],
    statModifierStyle?: StatModifierStyle,
    derivedValues?: DerivedValue[],
    tablesProjectIds?: string[],
    fields?: SheetField[],
  ): Observable<CampaignStat[]> {
    return this.http.put<CampaignStat[]>(`/api/sessions/${sessionId}/stats`, {
      stats,
      statModifierStyle,
      derivedValues,
      tablesProjectIds,
      fields,
    });
  }

  /** {@code trackExperience} undefined leaves it as it is. */
  saveCampaignSkills(
    sessionId: string,
    skills: CampaignSkill[],
    trackExperience?: boolean,
  ): Observable<CampaignSkill[]> {
    return this.http.put<CampaignSkill[]>(`/api/sessions/${sessionId}/skills`, {
      skills,
      trackExperience,
    });
  }

  /** GM: the layouts of the signed-in GM's other campaigns, to copy one from. */
  otherSheetLayouts(sessionId: string): Observable<SheetLayoutSource[]> {
    return this.http.get<SheetLayoutSource[]>(`/api/sessions/${sessionId}/sheet-layout/others`);
  }

  /** GM: saves how the campaign's sheets are laid out, the full sheet and the panel; answers with them as stored. */
  saveSheetLayouts(sessionId: string, layouts: SheetLayouts): Observable<SheetLayouts> {
    return this.http
      .put<SheetLayouts>(`/api/sessions/${sessionId}/sheet-layout`, layouts)
      .pipe(
        map((saved) => ({ layout: saved.layout ?? null, panelLayout: saved.panelLayout ?? null })),
      );
  }

  /** Every sheet the viewer may see: the GM all, a player those of the PCs they control. */
  sheets(sessionId: string): Observable<CharacterSheet[]> {
    return this.http.get<CharacterSheet[]>(`/api/sessions/${sessionId}/sheets`);
  }

  /** The sheet of a token's character (the GM any, a player those of the PCs they control). */
  sheet(sessionId: string, tokenId: string): Observable<CharacterSheet> {
    return this.http.get<CharacterSheet>(`/api/sessions/${sessionId}/tokens/${tokenId}/sheet`);
  }

  uploadSheet(sessionId: string, tokenId: string, sheet: SheetInput): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet`,
      sheet,
    );
  }

  /** Sets the experience collected in one of the skills of a token's character; the GM's is held until granted. */
  setExperience(
    sessionId: string,
    tokenId: string,
    skill: string,
    experience: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/experience`,
      { skill, experience },
    );
  }

  /** Sets the temporary modifier of one of the stats of a token's character; 0 takes it away. */
  setStatModifier(
    sessionId: string,
    tokenId: string,
    statId: string,
    modifier: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/stat-modifier`,
      { statId, modifier },
    );
  }

  /** GM: saves the campaign's whole library of gear, in order, and returns it as stored. */
  saveCampaignGear(sessionId: string, gear: Gear[]): Observable<Gear[]> {
    return this.http.put<Gear[]>(`/api/sessions/${sessionId}/gear`, { gear });
  }

  /** Turns a piece of the gear on a token's character's sheet on or off, or sets what is left of a weapon's durability. */
  setSheetGear(
    sessionId: string,
    tokenId: string,
    change: { gearId: string; active: boolean } | { gearId: string; durability: number },
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/gear`,
      change,
    );
  }

  /** Adds experience (negative: takes some away) to one of the skills of a token's character; it stays 0 or up. */
  addExperience(
    sessionId: string,
    tokenId: string,
    skill: string,
    add: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(
      `/api/sessions/${sessionId}/tokens/${tokenId}/sheet/experience`,
      { skill, add },
    );
  }

  /** GM: grants the experience held on every sheet of the campaign; tells how many characters had some. */
  grantAllHeldExperience(sessionId: string): Observable<number> {
    return this.http.post<number>(`/api/sessions/${sessionId}/experience/grant`, null);
  }

  /** Sets the current HP at a hit location, or the Total HP when {@code locationId} is null. */
  setCurrentHp(
    sessionId: string,
    tokenId: string,
    locationId: string | null,
    current: number,
  ): Observable<CharacterSheet> {
    return this.http.put<CharacterSheet>(`/api/sessions/${sessionId}/tokens/${tokenId}/sheet/hp`, {
      locationId,
      current,
    });
  }

  clearMapImage(sessionId: string, mapId: string): Observable<void> {
    return this.http.delete<void>(`/api/sessions/${sessionId}/maps/${mapId}/image`);
  }

  /** An image's bytes, or with {@code size} a small copy for lists (its shorter side about that many pixels). */
  imageUrl(sessionId: string, imageId: string, size?: number): string {
    return `/api/sessions/${sessionId}/images/${imageId}${tabQuery(size)}`;
  }
}
