import { NoticeLevel } from '../core/models';
import { IconName } from '../ui/icons';

/** How a level is shown and explained. */
export interface NoticeLevelInfo {
  readonly value: NoticeLevel;
  /** Its name, which a screen reader hears before the notice. */
  readonly label: string;
  /** Its icon, so that it is not told by color alone. */
  readonly icon: IconName;
  /** When to choose it, for the admin who writes the notice. */
  readonly use: string;
}

/** The levels of the admins' notices, the most severe first. */
export const NOTICE_LEVELS: readonly NoticeLevelInfo[] = [
  {
    value: 'CRITICAL',
    label: 'Critical',
    icon: 'critical',
    use: 'People cannot play, or must act now. Also shown on every board.',
  },
  {
    value: 'WARNING',
    label: 'Warning',
    icon: 'warning',
    use: 'Something is limited or planned, such as a restart. Also shown on every board.',
  },
  {
    value: 'INFO',
    label: 'Info',
    icon: 'info',
    use: 'News. On the home page only.',
  },
];

export function noticeLevel(level: NoticeLevel): NoticeLevelInfo {
  return NOTICE_LEVELS.find((l) => l.value === level)!;
}
