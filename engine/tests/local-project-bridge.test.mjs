import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const projectTemplate = path.join(repositoryRoot, 'project');
const viteConfig = path.join(repositoryRoot, 'vite.config.ts');
const viteCli = path.join(repositoryRoot, 'node_modules', 'vite', 'bin', 'vite.js');

async function unusedPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

test('local bridge reads and writes source files and serves ranged video media', async (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'present-bridge-test-'));
  const projectRoot = path.join(workspace, 'project');
  const port = await unusedPort();
  fs.cpSync(projectTemplate, projectRoot, { recursive: true });
  const server = spawn(process.execPath, [
    viteCli, '--config', viteConfig, '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--logLevel', 'error'
  ], { cwd: workspace, stdio: 'ignore' });
  t.after(async () => {
    server.kill('SIGTERM');
    await new Promise((resolve) => server.once('exit', resolve));
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  let response;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error(`Vite exited with ${server.exitCode}`);
    try {
      response = await fetch(`${baseUrl}/api/project`);
      if (response.ok) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(response?.ok, 'Vite project bridge did not start');
  const project = await response.json();
  assert.match(project.slides[0].source, /documentclass/);
  assert.equal(project.slides[0].sourceFile, 'main.tex');

  project.slides[0].source = `${project.slides[0].source}\n% bridge write check`;
  response = await fetch(`${baseUrl}/api/project`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const firstSlideDir = path.join(projectRoot, JSON.parse(fs.readFileSync(path.join(projectRoot, 'deck.json'), 'utf8')).slides[0].directory);
  assert.match(fs.readFileSync(path.join(firstSlideDir, 'main.tex'), 'utf8'), /bridge write check/);
  assert.equal('source' in JSON.parse(fs.readFileSync(path.join(firstSlideDir, 'slide.json'), 'utf8')), false);

  project.slides[0].sourceFile = 'main.js';
  project.slides[0].sourceLanguage = 'javascript';
  project.slides[0].source = 'console.log("renamed source");';
  response = await fetch(`${baseUrl}/api/project`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  assert.equal(response.status, 200);
  assert.equal(fs.existsSync(path.join(firstSlideDir, 'main.tex')), false);
  assert.equal(fs.readFileSync(path.join(firstSlideDir, 'main.js'), 'utf8'), 'console.log("renamed source");');

  fs.writeFileSync(path.join(firstSlideDir, 'existing.py'), 'keep this source');
  project.slides[0].sourceFile = 'existing.py';
  project.slides[0].sourceLanguage = 'python';
  project.slides[0].source = 'overwrite attempt';
  response = await fetch(`${baseUrl}/api/project`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  assert.equal(response.status, 400);
  assert.equal(fs.readFileSync(path.join(firstSlideDir, 'existing.py'), 'utf8'), 'keep this source');

  project.slides[0].sourceFile = 'main.js';
  project.slides[0].sourceLanguage = 'javascript';
  project.slides[0].source = 'console.log("renamed source");';
  fs.mkdirSync(path.join(projectRoot, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, 'assets', 'sample.mp4'), '0123456789');
  response = await fetch(`${baseUrl}/api/assets/sample.mp4`, { headers: { Range: 'bytes=2-5' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-type'), 'video/mp4');
  assert.equal(response.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await response.text(), '2345');

  project.slides.push({
    id: 'code-only',
    title: 'Source-only slide',
    type: 'Source',
    background: '#101411',
    notes: '',
    source: 'print("source only")',
    sourceFile: 'main.py',
    sourceLanguage: 'python',
  });
  response = await fetch(`${baseUrl}/api/project`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  assert.equal(response.status, 200);
  const projectAfterWrite = await (await fetch(`${baseUrl}/api/project`)).json();
  assert.deepEqual(projectAfterWrite.slides.at(-1).elements, []);
  assert.equal(projectAfterWrite.slides.at(-1).source, 'print("source only")');

  project.slides[0].renderedMedia = '../outside.mp4';
  response = await fetch(`${baseUrl}/api/project`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /renderedMedia/);
});
