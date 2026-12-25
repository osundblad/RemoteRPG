import script from '../../../public/telegram-login.js' with { loader: 'text' };
import { describe, expect, it, vi } from 'vitest';
import { TELEGRAM_NONCE_KEY } from './telegram-sign-in';

/** What Telegram puts in the fragment: the signed fields as base64 of their UTF-8 JSON. */
function telegramResult(fields: Record<string, unknown>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(fields));
  return btoa(String.fromCharCode(...bytes));
}

/**
 * Runs public/telegram-login.js, the page Telegram sends the user back to, with the browser it uses replaced by fakes:
 * the URL fragment, the tab's storage and the server.
 */
async function run(hash: string, storedNonce: string | null, status = 200, reason = '') {
  const storage = new Map<string, string>();
  if (storedNonce !== null) {
    storage.set(TELEGRAM_NONCE_KEY, storedNonce);
  }
  const sessionStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => storage.delete(key),
  };
  const message = { textContent: '', appendChild: vi.fn() };
  const document = {
    cookie: 'XSRF-TOKEN=token',
    getElementById: () => message,
    createElement: () => ({}),
  };
  const location = { hash, pathname: '/telegram-login.html', replace: vi.fn() };
  const history = { replaceState: vi.fn() };
  const fetch = vi.fn(async (url: string) => ({
    ok: url !== '/api/auth/telegram' || status === 200,
    status,
    json: async () => ({ status, message: reason }),
  }));

  new Function('document', 'location', 'history', 'sessionStorage', 'fetch', script)(
    document,
    location,
    history,
    sessionStorage,
    fetch,
  );
  await new Promise((resolve) => setTimeout(resolve));

  const signIn = fetch.mock.calls.find(([url]) => url === '/api/auth/telegram') as
    [string, RequestInit] | undefined;
  return {
    posted: signIn ? JSON.parse(signIn[1].body as string) : null,
    message: message.textContent,
    replacedWith: location.replace.mock.calls.map(([url]) => url),
    storedNonce: storage.get(TELEGRAM_NONCE_KEY) ?? null,
  };
}

describe('telegram-login.js', () => {
  const fields = { id: 4711, first_name: 'Åsa', auth_date: 1, hash: 'abc' };

  it("posts Telegram's result with the nonce this tab started the sign-in with, then goes home", async () => {
    const page = await run(`#tgAuthResult=${telegramResult(fields)}`, 'tab-nonce');

    expect(page.posted).toEqual({ nonce: 'tab-nonce', result: fields });
    expect(page.replacedWith).toEqual(['/']);
    expect(page.storedNonce).toBeNull(); // used once
  });

  it('posts nothing in a tab that did not start a sign-in, as when somebody sends a link with their result', async () => {
    const page = await run(`#tgAuthResult=${telegramResult(fields)}`, null);

    expect(page.posted).toBeNull();
    expect(page.message).toContain('not started in this tab');
  });

  it('says so when the server refuses the sign-in', async () => {
    const page = await run(`#tgAuthResult=${telegramResult(fields)}`, 'tab-nonce', 401);

    expect(page.message).toContain('did not work');
    expect(page.replacedWith).toEqual([]);
  });

  it('says the account is blocked when the server refuses a blocked user (403)', async () => {
    const page = await run(`#tgAuthResult=${telegramResult(fields)}`, 'tab-nonce', 403);

    expect(page.message).toContain('This account is blocked.');
    expect(page.replacedWith).toEqual([]);
  });

  it.each([
    ['taken', 'already has its own RemoteRPG account'],
    ['different', 'Nothing was changed.'],
    ['often', 'Not you? Sign in with your oldest one'],
  ])('says why when it was not the sign-in asked for (%s)', async (reason, why) => {
    const page = await run(`#tgAuthResult=${telegramResult(fields)}`, 'tab-nonce', 409, reason);

    expect(page.message).toContain(why);
    expect(page.replacedWith).toEqual([]);
  });

  it("goes home and forgets the nonce when the sign-in was canceled on Telegram's page", async () => {
    const page = await run('', 'tab-nonce');

    expect(page.posted).toBeNull();
    expect(page.replacedWith).toEqual(['/']);
    expect(page.storedNonce).toBeNull();
  });
});
