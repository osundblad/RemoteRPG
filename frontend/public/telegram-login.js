// Completes a Telegram sign-in. Telegram's login page sends the browser here with the signed result as
// #tgAuthResult=<base64 JSON> in the URL fragment, which browsers never send to the server; this posts it to
// /api/auth/telegram, which checks Telegram's signature, and then goes to the home page.
(function () {
  const message = document.getElementById('message');

  function fail(text) {
    message.textContent = text + ' ';
    const home = document.createElement('a');
    home.href = '/';
    home.textContent = 'Back to RemoteRPG';
    message.appendChild(home);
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

  const match = /tgAuthResult=([^&]+)/.exec(location.hash);
  history.replaceState(null, '', location.pathname); // the result is not left in the address bar or history
  if (!match) {
    location.replace('/'); // cancelled on Telegram's page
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
        body: JSON.stringify(fields),
      }),
    )
    .then((response) => {
      if (response.ok) {
        location.replace('/');
      } else if (response.status === 403) {
        fail('This account is blocked.');
      } else {
        fail('Telegram sign-in did not work. Try again.');
      }
    })
    .catch(() => fail('Cannot reach the server.'));
})();
