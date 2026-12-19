// The dev scripts' own tests, with Node's test runner (they are no part of the app): npm run test:scripts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backendArgs, backendProcesses, devLocalOptions, stopProcesses } from './dev-backends.mjs';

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
  const found = backendProcesses(commands({ pgrep: '101\n102\n', lsof: '102\n103\n' }, asked), 501);

  assert.deepEqual(found, [101, 102, 103]);
  assert.deepEqual(asked, [
    ['pgrep', '-u', '501', '-f', 'spring-boot:test-run'],
    ['lsof', '-t', '-a', '-u', '501', '-iTCP:8082', '-sTCP:LISTEN'],
  ]);
});

test('no backend running is none to stop', () => {
  assert.deepEqual(backendProcesses(commands({}), 501), []);
});

test('this script is never one of them', () => {
  assert.deepEqual(backendProcesses(commands({ pgrep: `${process.pid}\n7\n` }), 501), [7]);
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

test('dev:local takes --replace and --sign-in after its --, and refuses anything else', () => {
  assert.deepEqual(devLocalOptions([]), { replace: false, signIn: false });
  assert.deepEqual(devLocalOptions(['--sign-in']), { replace: false, signIn: true });
  assert.deepEqual(devLocalOptions(['--replace', '--sign-in']), { replace: true, signIn: true });
  assert.deepEqual(devLocalOptions(['--gm', '--sign-in']), {
    error: 'Unknown --gm; the options are --replace and --sign-in.',
  });
});

test('dev:local takes them typed without the -- too, which npm keeps in npm_config_* variables', () => {
  assert.deepEqual(devLocalOptions([], { npm_config_sign_in: 'true' }), {
    replace: false,
    signIn: true,
  });
  assert.deepEqual(devLocalOptions([], { npm_config_replace: 'true', npm_config_sign_in: '' }), {
    replace: true,
    signIn: false,
  });
});

test('the backend gets the dev-sign-in profile only with --sign-in, on port 8082 either way', () => {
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
