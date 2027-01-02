import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { win32 } from 'node:path';

const windows = process.platform === 'win32';

/** Whether a development backend answers on the port of this machine. */
async function answers(port) {
  try {
    await fetch(`http://localhost:${port}/api/auth/status`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

/**
 * Why another development backend may be running, or null: another of these on port 8082, or a development backend
 * on any port (port 8080 may be Docker's, which is why this script exists). A second one on the reused database
 * container would delete the first one's data when it starts (its startup cleanup keeps only the "stable" campaigns).
 */
export async function otherBackend() {
  if (await answers(8082)) return 'a backend answers on http://localhost:8082';
  if (!windows) {
    const found = testRuns(spawnSync);
    if (found.length) {
      return `a development backend is running (process ${found.join(', ')})`;
    }
  }
  return null;
}

/**
 * What pgrep looks for in the command lines (an extended regular expression): Maven's spring-boot:test-run goal, and
 * the development backend's main class, which the JVM that the goal starts runs, whether mvn, mvnd (whose daemon's
 * command line names no goal) or an IDE started it.
 */
export const DEV_BACKEND_PATTERN =
  'spring-boot:test-run|se\\.eris\\.rrpg\\.remoterpg\\.TestRemoteRpgApplication( |$)';

/**
 * The process ids of the development backends (of the user, when given): Maven running spring-boot:test-run, mvnd's
 * client asking its daemon for it, and the backend's JVM. Only processes whose program is java or mvnd and whose
 * command line names one of them, not a shell or a grep that only mentions the words.
 */
export function testRuns(run = spawnSync, user = undefined) {
  const owner = user === undefined ? [] : ['-u', String(user)];
  const named = run('pgrep', [...owner, '-f', DEV_BACKEND_PATTERN], { encoding: 'utf8' });
  if (named.status !== 0) return [];
  const candidates = ids(named.stdout).filter((id) => id !== process.pid);
  if (!candidates.length) return [];
  const programs = run('ps', ['-o', 'pid=,comm=', '-p', candidates.join(',')], {
    encoding: 'utf8',
  });
  if (programs.status !== 0) return [];
  return programs.stdout
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(.+)$/))
    .filter((match) => match && /(^|\/)(java|mvnd)$/.test(match[2]))
    .map((match) => Number(match[1]));
}

/** The numbers in a command's output, one a line: the process ids pgrep and lsof print. */
function ids(output) {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^\d+$/.test(line))
    .map(Number);
}

/**
 * The process ids of this user's development backends, for --replace: each spring-boot:test-run (Maven or mvnd's
 * client, and the backend's JVM, which in a terminal all get Ctrl+C's signal too; all of them, as they share the
 * reused database container) and what listens on port 8082. Not on Windows.
 */
export function backendProcesses(run = spawnSync, user = process.getuid?.()) {
  const found = new Set(testRuns(run, user));
  const listening = run('lsof', ['-t', '-a', '-u', String(user), '-iTCP:8082', '-sTCP:LISTEN'], {
    encoding: 'utf8',
  });
  if (listening.status === 0) ids(listening.stdout).forEach((id) => found.add(id));
  found.delete(process.pid);
  return [...found];
}

/** Whether the process is still there. */
function alive(id, kill) {
  try {
    kill(id, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * Asks the processes to stop, as Ctrl+C would (never killed outright: a backend stopped as planned writes the play
 * state it has not written yet), and waits until they have, up to waitMs. Gives the ids still running then.
 */
export async function stopProcesses(
  processes,
  {
    kill = process.kill,
    sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    waitMs = 60_000,
  } = {},
) {
  for (const id of processes) {
    try {
      kill(id, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  for (let waited = 0; ; waited += 500) {
    const left = processes.filter((id) => alive(id, kill));
    if (left.length === 0 || waited >= waitMs) return left;
    await sleep(500);
  }
}

/**
 * Who --sign-in=<who> signs the browser in as: the made-up users' keys on the development sign-in page
 * (DevSignInConfiguration in the backend's test sources), by the words one would use; a GM is an approved user who
 * creates a campaign.
 */
const PEOPLE = {
  super: 'superadmin',
  superadmin: 'superadmin',
  admin: 'admin',
  user: 'user',
  gm: 'user',
  pending: 'pending',
  guest: 'guest',
  // The page itself, to choose there: what the browser opens without --sign-in=<who>.
  picker: null,
};

const USAGE = `the options are --replace, --open and --sign-in=<${Object.keys(PEOPLE).join('|')}>`;

/**
 * What npm run dev:local is asked for: --replace (stop another development backend first); the made-up users of the
 * dev-sign-in profile (see docs/develop.md), unless --open asks for the server where anybody may host and nobody signs
 * in; and --sign-in=<who> to sign the browser in as one of them ({@code as}, the page's key; null for none). --sign-in
 * alone, which once turned the made-up users on, is still taken. They come from the arguments after -- or, typed
 * without the --, from the npm_config_* variables npm turns them into ("true", or the value after =). An error names
 * what it does not know, or what does not go together.
 */
export function devLocalOptions(args, env = {}) {
  const replace = args.includes('--replace') || env.npm_config_replace === 'true';
  let open = args.includes('--open') || env.npm_config_open === 'true';
  let askedSignIn = false;
  let who = null;
  const unknown = [];
  for (const arg of args) {
    if (arg === '--replace' || arg === '--open') continue;
    const signInArg = /^--sign-in(?:=(.*))?$/.exec(arg);
    if (signInArg) {
      askedSignIn = true;
      who = signInArg[1] ?? who;
    } else {
      unknown.push(arg);
    }
  }
  const fromNpm = env.npm_config_sign_in;
  if (fromNpm && fromNpm !== 'false') {
    askedSignIn = true;
    who = fromNpm === 'true' ? who : (who ?? fromNpm);
  }
  if (unknown.length > 0) {
    return { error: `Unknown ${unknown.join(' ')}; ${USAGE}.` };
  }
  if (who !== null && !Object.hasOwn(PEOPLE, who)) {
    return { error: `Unknown --sign-in=${who}; ${USAGE}.` };
  }
  if (open && askedSignIn) {
    return {
      error: '--open and --sign-in do not go together: on the open server nobody signs in.',
    };
  }
  return { replace, signIn: !open, as: who === null ? null : PEOPLE[who] };
}

/** Where the browser opens once both servers answer: the made-up user's form, or the page to choose one; null for the open server. */
export function browserUrl(options, key = null) {
  if (!options.signIn) return null;
  return options.as === null ? 'http://localhost:4200/api/auth/dev' : signInUrl(options.as, key);
}

/**
 * The development sign-in page, through Angular's proxy, sending the form of {@code as} itself: the key of the run
 * shows the page that this script opened it, not a link made elsewhere, and works once only (the backend forgets it),
 * so the address seen later (in the browser's history, say) only marks the form.
 */
export function signInUrl(as, key = null) {
  return `http://localhost:4200/api/auth/dev?as=${as}${key ? `&key=${key}` : ''}`;
}

/** The environment variable that hands the backend the run's key (Spring reads it as rrpg.dev.sign-in-key). */
export const SIGN_IN_KEY_VARIABLE = 'RRPG_DEV_SIGNINKEY';

/**
 * The run's key, which lets the sign-in page send a made-up user's form itself once (DevSignInConfiguration.RunKey in
 * the backend), or null: with NODE_DEBUG naming child_process, Node prints what this script starts, the backend's
 * environment and the browser opener's arguments, the key among them, so then the user's button is pressed by hand.
 * NODE_DEBUG is read as Node reads it: names split at commas, * for any characters, in any case.
 */
export function runKey(env = process.env, random = randomBytes) {
  const names = (env.NODE_DEBUG ?? '').split(',').map((name) => name.trim());
  const debugged = names.some(
    (name) =>
      name !== '' &&
      new RegExp(`^${name.replace(/[|\\{}()[\]^$+?.]/g, '\\$&').replaceAll('*', '.*')}$`, 'i').test(
        'child_process',
      ),
  );
  return debugged ? null : random(16).toString('hex');
}

/**
 * The backend's environment: this one, with the run's key when it has the made-up users; without any key when the run
 * has none (see {@link runKey}), not even one this environment holds.
 */
export function backendEnv(signIn, key, env = process.env) {
  if (!signIn) return env;
  const own = { ...env };
  delete own[SIGN_IN_KEY_VARIABLE];
  if (key !== null) own[SIGN_IN_KEY_VARIABLE] = key;
  return own;
}

/**
 * How to open the URL in the default browser on the platform, run without a shell: on Windows not through cmd's start,
 * which would end the command at the & before the key, and by rundll32's full path (see {@link rundll32}).
 */
export function openCommand(platform, url, env = process.env) {
  if (platform === 'darwin') return ['open', [url]];
  if (platform === 'win32') return [rundll32(env), ['url.dll,FileProtocolHandler', url]];
  return ['xdg-open', [url]];
}

/**
 * Windows' own rundll32, in System32 of the Windows folder: SystemRoot (in any case, as Windows' variables are), or
 * C:\Windows when that is not a folder of a drive. By its name alone Windows looks in the current folder first, the
 * checkout's frontend, where a rundll32.exe put there would be handed the address with the key.
 */
export function rundll32(env = process.env) {
  const name = Object.keys(env).find((key) => key.toLowerCase() === 'systemroot');
  const root = name === undefined ? '' : String(env[name]);
  const absolute = /^[A-Za-z]:\\[^"<>|?*]*$/.test(root) && !/(^|\\)\.\.?(\\|$)/.test(root.slice(3));
  return win32.join(absolute ? root : 'C:\\Windows', 'System32', 'rundll32.exe');
}

/** The URL as printed: without the run's key, which a log or a transcript of the terminal need not keep. */
export function withoutKey(url) {
  return url.replace(/&key=[^&]*/, '');
}

/**
 * Opens the URL in the default browser, saying so without the run's key. A browser opener that cannot be run (no
 * xdg-open, say, or one whose start fails at once: an argument list too long, no permission) is told by its error code
 * alone: Node's own report of the error would name its arguments, the key too.
 */
export function openBrowser(url, platform = process.platform, run = spawn, log = console) {
  const [command, args] = openCommand(platform, url);
  log.log(`Opening ${withoutKey(url)}`);
  const failed = (error) =>
    log.error(
      `Could not open the browser (${command}: ${error?.code ?? 'failed'}): ${openYourself(url)}`,
    );
  let child;
  try {
    child = run(command, args, { stdio: 'ignore', detached: true });
  } catch (error) {
    failed(error);
    return;
  }
  child.on('error', failed);
  child.unref();
}

/**
 * Waits until the backend answers through Angular's proxy, then opens the browser at the URL, once: only the wait is
 * tried again, every second, up to tries times, never the opening. Says where to go when the servers do not answer.
 */
export async function openWhenUp(
  url,
  {
    answer = (address) => fetch(address, { signal: AbortSignal.timeout(1500) }),
    open = openBrowser,
    sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    stopping = () => false,
    tries = 300,
    log = console,
  } = {},
) {
  for (let tried = 0; tried < tries && !stopping(); tried++) {
    let up = false;
    try {
      up = (await answer('http://localhost:4200/api/auth/status')).ok;
    } catch {
      // Not up yet.
    }
    if (up) {
      open(url);
      return;
    }
    await sleep(1000);
  }
  if (!stopping()) log.error(notUpText(url));
}

/** What dev:local says when the servers did not answer in time: where to go, without the run's key. */
export function notUpText(url) {
  return `Not up after five minutes: ${openYourself(url)}`;
}

/** Where to go by hand, without the run's key: then the user's button is pressed by hand too. */
function openYourself(url) {
  const shown = withoutKey(url);
  return shown === url
    ? `open ${url} yourself.`
    : `open ${shown} yourself and press the user's button.`;
}

/** Maven's arguments for the development backend on port 8082, with the made-up users' sign-in when asked for. */
export function backendArgs(signIn) {
  return [
    'spring-boot:test-run',
    '-Dspring-boot.run.arguments=--server.port=8082',
    ...(signIn ? ['-Dspring-boot.run.profiles=dev-sign-in'] : []),
  ];
}
