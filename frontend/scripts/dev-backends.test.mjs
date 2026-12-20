import { EventEmitter } from 'node:events';
// The dev scripts' own tests, with Node's test runner (they are no part of the app): npm run test:scripts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backendArgs,
  backendEnv,
  backendProcesses,
  browserUrl,
  devLocalOptions,
  openCommand,
  signInUrl,
  SIGN_IN_KEY_VARIABLE,
  stopProcesses,
  testRuns,
  withoutKey,
  notUpText,
  openBrowser,
} from './dev-backends.mjs';

/** A spawnSync that answers pgrep and lsof as given, and records what it was asked. */
function commands(answers, asked = []) {
  return (command, args) => {
    asked.push([command, ...args]);
    const out = answers[command];
    return out === undefined ? { status: 1, stdout: '' } : { status: 0, stdout: out };
  };
}

/** A process.kill over made-up processes, each stopping after the given number of looks once asked to. */
function processes(stopsAfter) {
  const asked = new Map();
  const signals = [];
  const kill = (id, signal) => {
    if (!(id in stopsAfter)) throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
    if (signal === 0) {
      if (asked.has(id) && asked.get(id) >= stopsAfter[id]) {
        throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
      }
      if (asked.has(id)) asked.set(id, asked.get(id) + 1);
      return true;
    }
    signals.push([id, signal]);
    asked.set(id, 0);
    return true;
  };
  return { kill, signals };
}

test("the backends are this user's test-runs and what listens on port 8082, each once", () => {
  const asked = [];
  const found = backendProcesses(
    commands(
      { pgrep: '101\n102\n', ps: '  101 /usr/bin/java\n  102 java\n', lsof: '102\n103\n' },
      asked,
    ),
    501,
  );

  assert.deepEqual(found, [101, 102, 103]);
  assert.deepEqual(asked, [
    ['pgrep', '-u', '501', '-f', 'spring-boot:test-run'],
    ['ps', '-o', 'pid=,comm=', '-p', '101,102'],
    ['lsof', '-t', '-a', '-u', '501', '-iTCP:8082', '-sTCP:LISTEN'],
  ]);
});

test('a shell or a grep that only mentions spring-boot:test-run is no backend', () => {
  const ps =
    '  201 /bin/zsh\n  202 grep\n  203 /Library/Java/jdk-25/Contents/Home/bin/java\n  204 javac\n';
  assert.deepEqual(backendProcesses(commands({ pgrep: '201\n202\n203\n204\n', ps }), 501), [203]);
  assert.deepEqual(testRuns(commands({ pgrep: '201\n202\n', ps: '  201 zsh\n  202 grep\n' })), []);
});

test('no backend running is none to stop', () => {
  assert.deepEqual(backendProcesses(commands({}), 501), []);
});

test('this script is never one of them', () => {
  assert.deepEqual(
    backendProcesses(commands({ pgrep: `${process.pid}\n7\n`, ps: '7 java\n' }), 501),
    [7],
  );
});

test('the backends are asked to stop as Ctrl+C would, and waited for', async () => {
  const { kill, signals } = processes({ 101: 2, 102: 4 });
  const naps = [];

  const left = await stopProcesses([101, 102], { kill, sleep: async (ms) => naps.push(ms) });

  assert.deepEqual(left, []);
  assert.deepEqual(signals, [
    [101, 'SIGTERM'],
    [102, 'SIGTERM'],
  ]);
  assert.ok(naps.length >= 4);
});

test('one gone already is no trouble', async () => {
  const { kill } = processes({ 101: 1 });

  assert.deepEqual(await stopProcesses([101, 999], { kill, sleep: async () => {} }), []);
});

test('one that does not stop in time is given back, never killed outright', async () => {
  const { kill, signals } = processes({ 101: Infinity });

  const left = await stopProcesses([101], { kill, sleep: async () => {}, waitMs: 2_000 });

  assert.deepEqual(left, [101]);
  assert.deepEqual(signals, [[101, 'SIGTERM']]);
});

test('dev:local has the made-up users unless --open asks for the server where nobody signs in', () => {
  assert.deepEqual(devLocalOptions([]), { replace: false, signIn: true, as: null });
  assert.deepEqual(devLocalOptions(['--open']), { replace: false, signIn: false, as: null });
  assert.deepEqual(devLocalOptions(['--replace', '--open']), {
    replace: true,
    signIn: false,
    as: null,
  });
  assert.deepEqual(devLocalOptions(['--sign-in']), { replace: false, signIn: true, as: null }); // as it once was
  assert.match(
    devLocalOptions(['--gm']).error,
    /^Unknown --gm; the options are --replace, --open and/,
  );
  for (const both of [
    ['--open', '--sign-in'],
    ['--sign-in=gm', '--open'],
  ]) {
    assert.equal(
      devLocalOptions(both).error,
      '--open and --sign-in do not go together: on the open server nobody signs in.',
    );
  }
});

test('--sign-in=<who> signs the browser in as a made-up user, by the words one would use', () => {
  const as = (who) => devLocalOptions([`--sign-in=${who}`]).as;
  assert.equal(as('gm'), 'user');
  assert.equal(as('user'), 'user');
  assert.equal(as('super'), 'superadmin');
  assert.equal(as('superadmin'), 'superadmin');
  assert.equal(as('admin'), 'admin');
  assert.equal(as('pending'), 'pending');
  assert.equal(as('guest'), 'guest');
  assert.equal(devLocalOptions(['--sign-in=gm']).signIn, true);
  assert.equal(
    devLocalOptions(['--sign-in=king']).error,
    'Unknown --sign-in=king; the options are --replace, --open and --sign-in=<super|superadmin|admin|user|gm|pending|guest|picker>.',
  );
  assert.match(devLocalOptions(['--sign-in=toString']).error, /^Unknown --sign-in=toString;/);
});

test('the browser opens on the page to choose a made-up user, or signed in as the one asked for; not when open', () => {
  assert.equal(browserUrl(devLocalOptions([])), 'http://localhost:4200/api/auth/dev');
  assert.equal(
    browserUrl(devLocalOptions(['--sign-in=picker'])),
    'http://localhost:4200/api/auth/dev',
  );
  assert.equal(
    browserUrl(devLocalOptions(['--sign-in=gm'])),
    'http://localhost:4200/api/auth/dev?as=user',
  );
  assert.equal(browserUrl(devLocalOptions(['--open'])), null);
});

test('dev:local takes them typed without the -- too, which npm keeps in npm_config_* variables', () => {
  assert.deepEqual(devLocalOptions([], { npm_config_open: 'true' }), {
    replace: false,
    signIn: false,
    as: null,
  });
  assert.deepEqual(devLocalOptions([], { npm_config_sign_in: 'gm', npm_config_replace: 'true' }), {
    replace: true,
    signIn: true,
    as: 'user',
  });
  assert.deepEqual(devLocalOptions([], { npm_config_replace: 'true', npm_config_sign_in: '' }), {
    replace: true,
    signIn: true,
    as: null,
  });
  assert.match(
    devLocalOptions([], { npm_config_open: 'true', npm_config_sign_in: 'true' }).error,
    /do not go together/,
  );
});

test('the browser opens on the sign-in page that sends the chosen form, on every platform', () => {
  const url = signInUrl('user');
  assert.equal(url, 'http://localhost:4200/api/auth/dev?as=user');
  assert.equal(
    browserUrl(devLocalOptions(['--sign-in=gm']), 'k3y'),
    'http://localhost:4200/api/auth/dev?as=user&key=k3y',
  );
  assert.deepEqual(openCommand('darwin', url), ['open', [url]]);
  assert.deepEqual(openCommand('linux', url), ['xdg-open', [url]]);
  const keyed = signInUrl('user', 'k3y');
  assert.deepEqual(openCommand('win32', keyed), [
    'rundll32',
    ['url.dll,FileProtocolHandler', keyed],
  ]);
  assert.equal(withoutKey(keyed), url, 'the key is not printed');
  assert.equal(withoutKey(url), url);
  assert.equal(
    notUpText(keyed),
    `Not up after five minutes: open ${url} yourself and press the user's button.`,
  );
  assert.equal(
    notUpText('http://localhost:4200/api/auth/dev'),
    'Not up after five minutes: open http://localhost:4200/api/auth/dev yourself.',
  );
});

test('a browser opener that cannot be run is reported without the key', () => {
  const keyed = signInUrl('user', 'k3y');
  const logged = [];
  const log = { log: (text) => logged.push(text), error: (text) => logged.push(text) };
  let failed;
  const started = [];
  const run = (command, args, options) => {
    started.push([command, args, options]);
    const child = new EventEmitter();
    child.unref = () => {};
    failed = () =>
      child.emit(
        'error',
        Object.assign(new Error(`spawn ${command} ENOENT`), { code: 'ENOENT', spawnargs: args }),
      );
    return child;
  };
  openBrowser(keyed, 'linux', run, log);
  failed();

  assert.deepEqual(started, [['xdg-open', [keyed], { stdio: 'ignore', detached: true }]]);
  assert.deepEqual(logged, [
    'Opening http://localhost:4200/api/auth/dev?as=user',
    "Could not open the browser (xdg-open: ENOENT): open http://localhost:4200/api/auth/dev?as=user yourself and press the user's button.",
  ]);
  assert.ok(logged.every((text) => !text.includes('k3y')));
});

test("the backend learns the run's key only with the made-up users", () => {
  const env = { PATH: '/bin' };
  assert.deepEqual(backendEnv(true, 'k3y', env), { PATH: '/bin', [SIGN_IN_KEY_VARIABLE]: 'k3y' });
  assert.equal(SIGN_IN_KEY_VARIABLE, 'RRPG_DEV_SIGNINKEY');
  assert.equal(backendEnv(false, 'k3y', env), env);
  assert.deepEqual(env, { PATH: '/bin' }, 'its own environment is left as it was');
});

test('the backend gets the dev-sign-in profile unless --open, on port 8082 either way', () => {
  assert.deepEqual(backendArgs(false), [
    'spring-boot:test-run',
    '-Dspring-boot.run.arguments=--server.port=8082',
  ]);
  assert.deepEqual(backendArgs(true), [
    'spring-boot:test-run',
    '-Dspring-boot.run.arguments=--server.port=8082',
    '-Dspring-boot.run.profiles=dev-sign-in',
  ]);
});
