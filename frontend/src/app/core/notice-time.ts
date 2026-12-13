/**
 * How long a notice of what was just done stays before it goes by itself, in milliseconds (see ui/notices.ts): a
 * success or other news, one with a button that answers it (Undo, Show), and an error or a warning, which take longer to
 * read and act on. Each fades away in its last {@link NOTICE_FADE_MS} (the class fading-away in styles.css, whose
 * transition is as long).
 */
export const NOTICE_SHOWN_MS = 5_000;
export const NOTICE_ACTION_MS = 10_000;
export const NOTICE_ERROR_MS = 8_000;
export const NOTICE_FADE_MS = 1_000;
