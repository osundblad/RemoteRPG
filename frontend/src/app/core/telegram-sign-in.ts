import { InjectionToken } from '@angular/core';

/**
 * Where the tab keeps the nonce of the Telegram sign-in it started, until the page Telegram sends it back to
 * (public/telegram-login.js, which reads this same key) posts it with Telegram's result. The tab's own storage, so a
 * link to that page opened anywhere else carries no nonce and signs nobody in.
 */
export const TELEGRAM_NONCE_KEY = 'rrpg.telegramSignIn';

/** Leaves the app for another site, such as Telegram's login page; tests replace it. */
export const LEAVE_FOR = new InjectionToken<(url: string) => void>('LEAVE_FOR', {
  providedIn: 'root',
  factory: () => (url: string) => location.assign(url),
});
