import { spawnSync } from 'node:child_process';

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
 * Why another development backend may be running, or null: another of these on port 8082, or a spring-boot:test-run
 * on any port (port 8080 may be Docker's, which is why this script exists). A second one on the reused database
 * container would delete the first one's data when it starts (its startup cleanup keeps only the "stable" campaigns).
 */
export async function otherBackend() {
  if (await answers(8082)) return 'a backend answers on http://localhost:8082';
  if (!windows) {
    const found = spawnSync('pgrep', ['-f', 'spring-boot:test-run'], { encoding: 'utf8' });
    if (found.status === 0) {
      return `spring-boot:test-run is running (process ${found.stdout.trim().split('\n').join(', ')})`;
    }
  }
  return null;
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
 * The process ids of this user's development backends, for --replace: each spring-boot:test-run (the Maven wrapper and
 * Maven, which stops the backend it started when it stops) and what listens on port 8082. Not on Windows.
 */
export function backendProcesses(run = spawnSync, user = process.getuid?.()) {
  const found = new Set();
  const testRuns = run('pgrep', ['-u', String(user), '-f', 'spring-boot:test-run'], {
    encoding: 'utf8',
  });
  if (testRuns.status === 0) ids(testRuns.stdout).forEach((id) => found.add(id));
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
 * dev-sign-in profile (see README), unless --open asks for the server where anybody may host and nobody signs in;
 * and --sign-in=<who> to sign the browser in as one of them ({@code as}, the page's key; null for none). --sign-in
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
export function browserUrl(options) {
  if (!options.signIn) return null;
  return options.as === null ? 'http://localhost:4200/api/auth/dev' : signInUrl(options.as);
}

/** The development sign-in page, through Angular's proxy, sending the form of {@code as} itself. */
export function signInUrl(as) {
  return `http://localhost:4200/api/auth/dev?as=${as}`;
}

/** How to open the URL in the default browser on the platform. */
export function openCommand(platform, url) {
  if (platform === 'darwin') return ['open', [url]];
  if (platform === 'win32') return ['cmd', ['/c', 'start', '""', url]];
  return ['xdg-open', [url]];
}

/** Maven's arguments for the development backend on port 8082, with the made-up users' sign-in when asked for. */
export function backendArgs(signIn) {
  return [
    'spring-boot:test-run',
    '-Dspring-boot.run.arguments=--server.port=8082',
    ...(signIn ? ['-Dspring-boot.run.profiles=dev-sign-in'] : []),
  ];
}

/**
 * The request headers Angular's development server takes, in bytes: Node's own limit is 16 KB, and the browser sends
 * every cookie of localhost, whatever other project on whatever port set it; past the limit no page loads at all.
 * The backend's dev profile takes as much (server.max-http-request-header-size in application-dev.yaml).
 */
export const DEV_MAX_HEADER_BYTES = 65536;

/** The environment Angular's development server runs in: the given one, with Node taking larger request headers. */
export function angularEnv(env) {
  const raised = `--max-http-header-size=${DEV_MAX_HEADER_BYTES}`;
  return { ...env, NODE_OPTIONS: env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ${raised}` : raised };
}
