// Completes a Telegram sign-in. Telegram's login page sends the browser here with the signed result as
// #tgAuthResult=<base64 JSON> in the URL fragment, which browsers never send to the server; this posts it to
// /api/auth/telegram, which checks Telegram's signature, and then goes to the home page.
//
// The result counts only with the nonce this tab got when the home page started the sign-in (kept in the tab's
// sessionStorage under the key TELEGRAM_NONCE_KEY in src/app/core/telegram-sign-in.ts). A link to this page opened in
// any other tab has none, so somebody else's Telegram result in such a link signs nobody in.
(function () {
  const NONCE_KEY = 'rrpg.telegramSignIn';
  const ASKED_KEY = 'rrpg.signingIn'; // SIGNING_IN_KEY in src/app/pages/home-page.ts
  const message = document.getElementById('message');

  function fail(text, href, label) {
    forgetAdding();
    message.textContent = text + ' ';
    const link = document.createElement('a');
    link.href = href || '/';
    link.textContent = label || 'Back to RemoteRPG';
    message.appendChild(link);
  }

  // None was added, so the home page is not to say that one was.
  function forgetAdding() {
    try {
      if ((sessionStorage.getItem(ASKED_KEY) || '').startsWith('add:')) {
        sessionStorage.removeItem(ASKED_KEY);
      }
    } catch (e) {
      // Nothing is kept in this browser
    }
  }

  function decode(base64) {
    const standard = base64.replace(/-/g, '+').replace(/_/g, '/');
    const padded = standard + '='.repeat((4 - (standard.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function cookie(name) {
    const found = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
    return found ? decodeURIComponent(found.slice(name.length + 1)) : '';
  }

  // The nonce is used once, whatever happens next.
  function takeNonce() {
    try {
      const nonce = sessionStorage.getItem(NONCE_KEY);
      sessionStorage.removeItem(NONCE_KEY);
      return nonce;
    } catch (e) {
      return null;
    }
  }

  const match = /tgAuthResult=([^&]+)/.exec(location.hash);
  history.replaceState(null, '', location.pathname); // the result is not left in the address bar or history
  const nonce = takeNonce();
  if (!match) {
    location.replace('/'); // canceled on Telegram's page
    return;
  }
  if (!nonce) {
    fail('This sign-in with Telegram was not started in this tab. Start it from the home page.');
    return;
  }
  let fields;
  try {
    fields = decode(match[1]);
  } catch (e) {
    fail('Telegram sent something unreadable.');
    return;
  }
  // The server hands out the CSRF cookie on any request; this page's own request has fetched it.
  fetch('/api/auth/status', { credentials: 'same-origin' })
    .then(() =>
      fetch('/api/auth/telegram', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': cookie('XSRF-TOKEN') },
        body: JSON.stringify({ nonce: nonce, result: fields }),
      }),
    )
    .then((response) => {
      if (response.ok) {
        location.replace('/');
      } else if (response.status === 403) {
        fail('This account is blocked.');
      } else if (response.status === 409) {
        // Not what was asked for under "Ways to sign in": the browser stays signed in as it was
        return response.json().then((refusal) => {
          if (refusal.message === 'full') {
            fail(
              'Nothing was added: your account has all the ways to sign in it can have (5). Remove one first.',
              '/#/ways',
              'Ways to sign in',
            );
            return;
          }
          fail(
            refusal.message === 'different'
              ? 'That was a different Telegram account. Nothing was changed.'
              : refusal.message === 'often'
                ? 'Many ways to sign in were added to this account today. Try again tomorrow. Not you? Sign in with your oldest one, and remove what is not yours.'
                : "That Telegram account already has its own RemoteRPG account, so it can't be added here.",
          );
        });
      } else {
        fail('Telegram sign-in did not work. Try again.');
      }
    })
    .catch(() => fail('Cannot reach the server.'));
})();
