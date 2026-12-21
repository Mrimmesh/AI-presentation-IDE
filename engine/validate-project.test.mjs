import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const validator = path.join(here, 'validate-project.mjs');
const makeProject = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'present-validator-'));
  fs.mkdirSync(path.join(root, 'slides', '01-intro'), { recursive: true });
  fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify({ name: 'Test', version: 1, format: 'present-project' }));
  fs.writeFileSync(path.join(root, 'theme.json'), JSON.stringify({ name: 'Test theme', background: '#141817', primary: '#c7f36b' }));
  fs.writeFileSync(path.join(root, 'symbols.json'), JSON.stringify({ version: 1, symbols: [] }));
  fs.writeFileSync(path.join(root, 'deck.json'), JSON.stringify({ slides: [{ id: 'intro', directory: 'slides/01-intro', title: 'Intro' }] }));
  fs.writeFileSync(path.join(root, 'slides', '01-intro', 'slide.json'), JSON.stringify({
    id: 'intro', title: 'Intro', elements: [
      { id: 'heading', type: 'title', text: 'Hello', x: 8, y: 10, w: 70, h: 20, fontSize: 40 }
    ]
  }));
  return root;
};
const run = (root) => spawnSync(process.execPath, [validator], {
  cwd: root,
  env: { ...process.env, PRESENT_PROJECT_DIR: root },
  encoding: 'utf8'
});

test('accepts a structurally valid project', (t) => {
  const root = makeProject();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = run(root);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.valid, true);
  assert.equal(report.slides, 1);
  assert.equal(report.errors, 0);
});

test('reports missing required project files', (t) => {
  const root = makeProject();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.rmSync(path.join(root, 'symbols.json'));
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Missing required file: symbols.json/);
});

test('rejects slide directories outside the project root', (t) => {
  const root = makeProject();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const deckPath = path.join(root, 'deck.json');
  fs.writeFileSync(deckPath, JSON.stringify({ slides: [{ id: 'escape', directory: '../outside' }] }));
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /directory escapes project root/);
});

test('reports duplicate slide and element ids', (t) => {
  const root = makeProject();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const slidePath = path.join(root, 'slides', '01-intro', 'slide.json');
  const slide = JSON.parse(fs.readFileSync(slidePath, 'utf8'));
  slide.elements.push({ ...slide.elements[0] });
  fs.writeFileSync(slidePath, JSON.stringify(slide));
  fs.writeFileSync(path.join(root, 'deck.json'), JSON.stringify({
    slides: [
      { id: 'intro', directory: 'slides/01-intro', title: 'Intro' },
      { id: 'intro', directory: 'slides/01-intro', title: 'Duplicate' }
    ]
  }));
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Duplicate slide id/);
  assert.match(result.stdout, /Duplicate element id/);
});

test('reports malformed JSON without crashing', (t) => {
  const root = makeProject();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'theme.json'), '{bad json');
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Invalid JSON in theme.json/);
});

test('handles malformed image asset URL encoding without crashing', (t) => {
  const root = makeProject();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const slidePath = path.join(root, 'slides', '01-intro', 'slide.json');
  const slide = JSON.parse(fs.readFileSync(slidePath, 'utf8'));
  slide.elements.push({ id: 'bad-image', type: 'image', assetUrl: '/api/assets/%E0%A4%A', x: 1, y: 1, w: 20, h: 20 });
  fs.writeFileSync(slidePath, JSON.stringify(slide));
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Missing or unsafe image asset/);
});

test('rejects image asset symlinks that resolve outside the project', (t) => {
  const root = makeProject();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'present-asset-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(outside, 'leak.png'), 'not actually an image');
  fs.symlinkSync(path.join(outside, 'leak.png'), path.join(root, 'assets', 'leak.png'));
  const slidePath = path.join(root, 'slides', '01-intro', 'slide.json');
  const slide = JSON.parse(fs.readFileSync(slidePath, 'utf8'));
  slide.elements.push({ id: 'linked-image', type: 'image', assetUrl: 'leak.png', x: 1, y: 1, w: 20, h: 20 });
  fs.writeFileSync(slidePath, JSON.stringify(slide));
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Missing or unsafe image asset/);
});
