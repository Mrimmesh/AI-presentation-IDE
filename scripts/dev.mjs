import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2];
const npmCli = process.env.npm_execpath;

if (!['all', 'backend'].includes(mode)) {
  throw new Error('Usage: npm run dev | npm run dev:be');
}
if (!npmCli) {
  throw new Error('Run this launcher through npm so npm_execpath is available.');
}

const require = createRequire(import.meta.url);
const viteCli = path.resolve(path.dirname(require.resolve('vite')), '../../bin/vite.js');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'slideforge-dev-'));
const projectPath = path.join(tempRoot, 'demo-lecture');
const children = new Set();
const services = [];
const childExits = new Map();
const childErrors = new Map();
let stopping = false;
let stopSignal;
let stopPromise;
let resolveSignal;
const signalRequested = new Promise((resolve) => {
  resolveSignal = resolve;
});

function requestStop(signal) {
  if (!stopPromise) {
    stopping = true;
    stopSignal = signal;
    stopPromise = (async () => {
      const activeChildren = [...children];
      for (const child of activeChildren) {
        if (child.exitCode === null && child.signalCode === null) child.kill(signal);
      }
      await Promise.all(activeChildren.map((child) => waitForExit(child)));
    })();
  }
  return stopPromise;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    resolveSignal(signal);
    void requestStop(signal).catch((error) => {
      process.stderr.write(`${error instanceof Error ? error.message : 'Failed to stop development servers.'}\n`);
      process.exitCode = 1;
    });
  });
}

async function runNpm(args) {
  const child = start(process.execPath, [npmCli, ...args], process.env);
  const outcome = await waitForExit(child);
  if (outcome.error) throw outcome.error;
  if (outcome.code !== 0) throw new Error(`npm ${args.join(' ')} failed (${outcome.signal ?? outcome.code}).`);
}

function start(command, args, env, service = false, cwd = repoRoot) {
  if (stopping) throw new Error('Development startup was interrupted.');
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: 'inherit',
  });
  children.add(child);
  if (service) services.push(child);
  childExits.set(child, new Promise((resolve) => {
    child.once('error', (error) => {
      childErrors.set(child, error);
      children.delete(child);
      resolve({ child, error });
    });
    child.once('exit', (code, signal) => {
      children.delete(child);
      resolve({ child, code, signal });
    });
  }));
  return child;
}

function waitForExit(child) {
  return childExits.get(child);
}

async function waitForBackend(child) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const childError = childErrors.get(child);
    if (childError) throw childError;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('The SlideForge backend exited before becoming ready.');
    }
    try {
      const response = await fetch('http://127.0.0.1:4317/api/health', {
        signal: AbortSignal.timeout(1_000),
      });
      if (response.ok) return;
    } catch {
      // The backend is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('The SlideForge backend did not become ready within 15 seconds.');
}

async function stopChildren(signal) {
  await requestStop(signal);
}

try {
  await cp(path.join(repoRoot, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  await runNpm(['run', 'build', '--workspace', '@slideforge/backend']);

  const backend = start(
    process.execPath,
    [path.join(repoRoot, 'backend/.build/cli/main.js'), 'serve', projectPath],
    { ...process.env, SLIDEFORGE_BUILDER: 'mock', SLIDEFORGE_HOST: '127.0.0.1', SLIDEFORGE_PORT: '4317' },
    true,
  );
  await waitForBackend(backend);

  if (mode === 'all') {
    start(
      process.execPath,
      [viteCli, '--host', '127.0.0.1', '--port', '5173', '--strictPort'],
      { ...process.env, VITE_API_MODE: 'live' },
      true,
      path.join(repoRoot, 'frontend'),
    );
  }

  const firstExit = Promise.race(services.map(waitForExit));
  const outcome = await Promise.race([signalRequested, firstExit]);
  await stopChildren(typeof outcome === 'string' ? outcome : 'SIGTERM');
  if (typeof outcome === 'string') process.exitCode = outcome === 'SIGINT' ? 130 : 143;
  else process.exitCode = outcome.error ? 1 : outcome.code ?? 1;
} catch (error) {
  if (!stopping) throw error;
  process.exitCode = stopSignal === 'SIGINT' ? 130 : 143;
} finally {
  await stopChildren('SIGTERM');
  await rm(tempRoot, { recursive: true, force: true });
}
