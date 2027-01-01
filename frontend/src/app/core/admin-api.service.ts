import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import {
  AccountDeletionPreview,
  AdminLimit,
  AdminMessages,
  AdminSession,
  AdminSiteNotice,
  AdminTrashedCampaign,
  AdminUser,
  BackupDestination,
  BackupStatus,
  CampaignDeletionPreview,
  CampaignPictures,
  ImageImportResult,
  ImageInfo,
  ImageType,
  ImagesDeleted,
  NewOwnerChoices,
  PicturesSummary,
  SessionInfo,
  SharedCampaigns,
  SignInWay,
  SiteNoticeChange,
  TestMessageSent,
  UserStatus,
} from './models';
import { tabQuery } from './api-urls';

/**
 * REST API of the admin pages: every campaign and user of the installation, the database backups, and a campaign's
 * archive and images. The server permits game masters, admins or superadmins only, as each says.
 */
@Injectable({ providedIn: 'root' })
export class AdminApiService {
  private readonly http = inject(HttpClient);

  /** Every campaign in the installation. The server permits game masters only. */
  adminSessions(): Observable<AdminSession[]> {
    return this.http.get<AdminSession[]>('/api/admin/sessions');
  }

  /** Admin: how many campaigns nobody owns. */
  ownerlessCampaigns(): Observable<{ count: number }> {
    return this.http.get<{ count: number }>('/api/admin/sessions/ownerless');
  }

  /** Admin: renames the campaign for everybody in it, and returns the name as stored. */
  renameCampaign(sessionId: string, name: string): Observable<{ name: string }> {
    return this.http.put<{ name: string }>(`/api/admin/sessions/${sessionId}/name`, { name });
  }

  /** Admin: who the campaign can be given to. */
  newOwnerChoices(sessionId: string): Observable<NewOwnerChoices> {
    return this.http.get<NewOwnerChoices>(`/api/admin/sessions/${sessionId}/new-owners`);
  }

  /** Admin: gives the campaign to the approved user. */
  setCampaignOwner(sessionId: string, userId: string): Observable<void> {
    return this.http.put<void>(`/api/admin/sessions/${sessionId}/owner`, { userId });
  }

  /** Every user, those waiting for approval first; admins only. */
  adminUsers(): Observable<AdminUser[]> {
    return this.http.get<AdminUser[]>('/api/admin/users');
  }

  /** Admin: the notices up at the top of the home page, with their times, in the order they are shown. */
  siteNotices(): Observable<AdminSiteNotice[]> {
    return this.http.get<AdminSiteNotice[]>('/api/admin/notices');
  }

  /** Admin: puts up a notice; refused when three are up. */
  putUpNotice(notice: SiteNoticeChange): Observable<AdminSiteNotice> {
    return this.http.post<AdminSiteNotice>('/api/admin/notices', notice);
  }

  /** Admin: changes a notice that is up; a 404 once it was taken down. */
  changeNotice(id: string, notice: SiteNoticeChange): Observable<AdminSiteNotice> {
    return this.http.put<AdminSiteNotice>(`/api/admin/notices/${id}`, notice);
  }

  takeDownNotice(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/notices/${id}`);
  }

  /** Admin: puts a notice just taken down back up, as it was. */
  putBackNotice(id: string): Observable<void> {
    return this.http.post<void>(`/api/admin/notices/${id}/put-back`, null);
  }

  /** Admin: the ways the user signs in, the oldest first. */
  userSignInWays(userId: string): Observable<SignInWay[]> {
    return this.http.get<SignInWay[]>(`/api/admin/users/${userId}/sign-ins`);
  }

  /** Admin: removes one of the user's ways to sign in; the browsers signed in with it are signed out. */
  removeUserSignInWay(userId: string, id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/users/${userId}/sign-ins/${id}`);
  }

  /** Admin: what deleting the user's account would take with it. */
  userDeletion(userId: string): Observable<AccountDeletionPreview> {
    return this.http.get<AccountDeletionPreview>(`/api/admin/users/${userId}/deletion`);
  }

  /** Admin: deletes the user's account and what belongs to it (an admin's only as a superadmin). */
  deleteUser(userId: string, shared: SharedCampaigns | null): Observable<void> {
    return this.http.delete<void>(`/api/admin/users/${userId}`, {
      params: shared ? { shared } : {},
    });
  }

  /**
   * Admin: approves, blocks or unblocks a user; a superadmin also makes or unmakes admins. Given `shownStatus`, the
   * status the user was shown with, the server refuses (409) to change that of one who has got another meanwhile.
   */
  updateUser(
    userId: string,
    change: {
      status?: UserStatus;
      admin?: boolean;
      displayName?: string;
      shownStatus?: UserStatus;
    },
  ): Observable<AdminUser> {
    return this.http.patch<AdminUser>(`/api/admin/users/${userId}`, change);
  }

  /** Admin: the messages they get themselves on Telegram. */
  adminMessages(): Observable<AdminMessages> {
    return this.http.get<AdminMessages>('/api/admin/messages');
  }

  /** Admin: whether they are told on Telegram when the server cannot use its database. */
  setOutageMessages(outages: boolean): Observable<AdminMessages> {
    return this.http.put<AdminMessages>('/api/admin/messages', { outages });
  }

  /** Admin: sends them a message on Telegram now, and says whether it was taken. */
  sendTestMessage(): Observable<{ sent: TestMessageSent }> {
    return this.http.post<{ sent: TestMessageSent }>('/api/admin/messages/test', null);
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

  /** Admin: the server's limits, with what each can be set to. */
  limits(): Observable<AdminLimit[]> {
    return this.http.get<AdminLimit[]>('/api/admin/limits');
  }

  /**
   * Superadmin: changes the limits in {@code values}, by their keys, all or none; gives them all. {@code was} is what
   * the page showed for each: 409 when one is another now, as somebody else changed it.
   */
  changeLimits(
    values: Readonly<Record<string, number>>,
    was: Readonly<Record<string, number>>,
  ): Observable<AdminLimit[]> {
    return this.http.patch<AdminLimit[]>('/api/admin/limits', { values, was });
  }

  /** What deleting a campaign would take with it. */
  sessionDeletion(sessionId: string): Observable<CampaignDeletionPreview> {
    return this.http.get<CampaignDeletionPreview>(`/api/admin/sessions/${sessionId}/deletion`);
  }

  /** Moves a campaign to the trash, closing it for everybody in it. */
  deleteAdminSession(sessionId: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/sessions/${sessionId}`);
  }

  /** Admin: every campaign in the trash, the latest deleted first. */
  trashedSessions(): Observable<AdminTrashedCampaign[]> {
    return this.http.get<AdminTrashedCampaign[]>('/api/admin/sessions/trash');
  }

  /** Admin: restores a campaign from the trash, with everything and everybody in it. */
  restoreSession(sessionId: string): Observable<void> {
    return this.http.post<void>(`/api/admin/sessions/${sessionId}/restore`, null);
  }

  /** Admin: permanently removes a campaign in the trash and everything belonging to it. */
  deleteSessionForGood(sessionId: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/sessions/${sessionId}/for-good`);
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

  /**
   * A campaign's pictures for its Pictures page, each with its width and height and what of the campaign shows it,
   * and the campaign's name. The server permits the campaign's game master and admins only.
   */
  campaignPictures(sessionId: string): Observable<CampaignPictures> {
    return this.http.get<CampaignPictures>(`/api/admin/sessions/${sessionId}/pictures`);
  }

  /** A campaign's pictures in numbers, for the Campaign page. The server permits game masters only. */
  picturesSummary(sessionId: string): Observable<PicturesSummary> {
    return this.http.get<PicturesSummary>(`/api/admin/sessions/${sessionId}/pictures/summary`);
  }

  /**
   * Deletes those of the pictures that nothing of the campaign shows, and says which went and which were kept (as
   * something shows them by now, or they come with the app). The server permits game masters only.
   */
  deleteUnusedImages(sessionId: string, ids: readonly string[]): Observable<ImagesDeleted> {
    return this.http.post<ImagesDeleted>(`/api/admin/sessions/${sessionId}/images/delete-unused`, {
      ids,
    });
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

  /**
   * Deletes a picture of a campaign, its bytes too unless another picture shows them. Refused (409, saying what) while
   * anything of the campaign shows it. The server permits game masters only.
   */
  deleteImage(sessionId: string, imageId: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/sessions/${sessionId}/images/${imageId}`);
  }

  /**
   * Merges a campaign's pictures that are the same picture more than once (the same bytes, name and type) into one
   * each, and says how many went. The server permits game masters only.
   */
  mergeDuplicateImages(sessionId: string): Observable<{ merged: number }> {
    return this.http.post<{ merged: number }>(
      `/api/admin/sessions/${sessionId}/images/merge-duplicates`,
      {},
    );
  }

  /** A picture of the campaign as a file, named as the picture. The server permits game masters only. */
  async imageFile(sessionId: string, image: ImageInfo): Promise<File> {
    const blob = await firstValueFrom(
      this.http.get(this.adminImageUrl(sessionId, image.id), { responseType: 'blob' }),
    );
    return new File([blob], image.name, { type: image.contentType });
  }

  /**
   * Puts a smaller file of a picture in its place: everything that showed the picture shows the new one, whose id this
   * gives, and the original stays, unused, under a name that says so. The server permits game masters only.
   */
  makeImageSmaller(
    sessionId: string,
    imageId: string,
    file: File,
  ): Observable<{ imageId: string; originalId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ imageId: string; originalId: string }>(
      `/api/admin/sessions/${sessionId}/images/${imageId}/smaller`,
      body,
    );
  }

  /** Takes that back: the original in the smaller picture's place, which is deleted. */
  putOriginalImageBack(sessionId: string, imageId: string, originalId: string): Observable<void> {
    return this.http.post<void>(
      `/api/admin/sessions/${sessionId}/images/${imageId}/original/${originalId}`,
      {},
    );
  }

  /** The bytes of any campaign's image, for the admin page previews. The server permits game masters only. */
  adminImageUrl(sessionId: string, imageId: string, size?: number): string {
    return `/api/admin/sessions/${sessionId}/images/${imageId}/data${tabQuery(size)}`;
  }
}
