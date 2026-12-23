/** How much a notice of the admins matters: people cannot play or must act, something is limited, or news. */
export type NoticeLevel = 'CRITICAL' | 'WARNING' | 'INFO';

/** A notice the admins put up for everybody, at the top of the home page (and on the board, unless it is news). */
export interface SiteNotice {
  id: string;
  level: NoticeLevel;
  /** As it was written, in Markdown. */
  text: string;
}

/** A notice as the admins see it, with its times. */
export interface AdminSiteNotice extends SiteNotice {
  /** When it was put up, as an instant (ISO 8601). */
  putUpAt: string;
  /** When it is taken down by itself; null: not until an admin does. */
  takeDownAt: string | null;
}

/** What a notice is to say, as an admin puts it up or changes it. */
export type SiteNoticeChange = Pick<AdminSiteNotice, 'level' | 'text' | 'takeDownAt'>;
