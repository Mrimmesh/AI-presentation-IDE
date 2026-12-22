import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureProject, readProjectSnapshot, writeProjectSnapshot } from './project-store.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'present-store-'));
  ensureProject(root);
  fs.mkdirSync(path.join(root, 'slides', '01-intro'), { recursive: true });
  fs.mkdirSync(path.join(root, 'slides', '02-detail'), { recursive: true });
  fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify({ name: 'Test deck', version: 3, format: 'present-project', custom: 'keep-me' }, null, 2));
  fs.writeFileSync(path.join(root, 'deck.json'), JSON.stringify({ metadata: { author: 'test' }, slides: [
    { id: 'intro', directory: 'slides/01-intro', title: 'Intro', custom: 'entry-field' },
    { id: 'detail', directory: 'slides/02-detail', title: 'Detail' }
  ] }, null, 2));
  fs.writeFileSync(path.join(root, 'theme.json'), JSON.stringify({ name: 'Test theme', background: '#111111', customToken: 7 }, null, 2));
  fs.writeFileSync(path.join(root, 'symbols.json'), JSON.stringify({ version: 1, symbols: [{ id: 'logo' }] }, null, 2));
  fs.writeFileSync(path.join(root, 'slides', '01-intro', 'slide.json'), JSON.stringify({ id: 'intro', title: 'Intro', type: 'Title', notes: 'opening', elements: [{ id: 'heading', type: 'title', text: 'Hello', x: 1, y: 2, w: 80, h: 20 }] }, null, 2));
  fs.writeFileSync(path.join(root, 'slides', '02-detail', 'slide.json'), JSON.stringify({ id: 'detail', title: 'Detail', elements: [{ id: 'body', type: 'body', text: 'World', x: 5, y: 5, w: 70, h: 30 }] }, null, 2));
  return root;
}

const cleanup = (t, root) => t.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('reorders slides without changing stable directories or metadata', (t) => {
  const root = fixture(); cleanup(t, root);
  const before = readProjectSnapshot(root);
  const result = writeProjectSnapshot(root, { ...before, slides: [...before.slides].reverse() }, { expectedRevision: before._revision });
  const deck = JSON.parse(fs.readFileSync(path.join(root, 'deck.json'), 'utf8'));
  assert.deepEqual(deck.slides.map((slide) => slide.id), ['detail', 'intro']);
  assert.deepEqual(deck.slides.map((slide) => slide.directory), ['slides/02-detail', 'slides/01-intro']);
  assert.deepEqual(deck.metadata.author, 'test');
  assert.equal(deck.slides[1].custom, 'entry-field');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'project.json'), 'utf8')).custom, 'keep-me');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'theme.json'), 'utf8')).customToken, 7);
  assert.equal(result.preservedDirectories, 2);
  assert.notEqual(result.revision, before._revision);
});

test('rejects a stale revision without modifying project files', (t) => {
  const root = fixture(); cleanup(t, root);
  const initial = readProjectSnapshot(root);
  const themePath = path.join(root, 'theme.json');
  const theme = JSON.parse(fs.readFileSync(themePath, 'utf8'));
  theme.background = '#222222';
  fs.writeFileSync(themePath, JSON.stringify(theme, null, 2));
  const changedBefore = fs.readFileSync(themePath, 'utf8');
  assert.throws(() => writeProjectSnapshot(root, { ...initial, name: 'Stale overwrite' }, { expectedRevision: initial._revision }), (error) => error.code === 'PROJECT_CONFLICT' && typeof error.currentRevision === 'string');
  assert.equal(fs.readFileSync(themePath, 'utf8'), changedBefore);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'project.json'), 'utf8')).name, 'Test deck');
});

test('rejects duplicate slide ids before writing anything', (t) => {
  const root = fixture(); cleanup(t, root);
  const initial = readProjectSnapshot(root);
  const before = fs.readFileSync(path.join(root, 'deck.json'), 'utf8');
  assert.throws(() => writeProjectSnapshot(root, { ...initial, slides: [initial.slides[0], initial.slides[0]] }, { expectedRevision: initial._revision }), /Duplicate slide id/);
  assert.equal(fs.readFileSync(path.join(root, 'deck.json'), 'utf8'), before);
});

test('rejects slide directories that are symbolic links outside the project', (t) => {
  const root = fixture(); cleanup(t, root);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'present-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'slide.json'), JSON.stringify({ id: 'escape', title: 'Escape', elements: [] }));
  fs.rmSync(path.join(root, 'slides', '01-intro'), { recursive: true });
  fs.symlinkSync(outside, path.join(root, 'slides', '01-intro'), 'dir');
  assert.throws(() => readProjectSnapshot(root), /resolves outside root/);
});

test('supports legacy saves without a revision precondition and returns a new revision', (t) => {
  const root = fixture(); cleanup(t, root);
  const current = readProjectSnapshot(root);
  const result = writeProjectSnapshot(root, { ...current, name: 'Legacy save' });
  const reloaded = readProjectSnapshot(root);
  assert.equal(reloaded.name, 'Legacy save');
  assert.equal(result.revision, reloaded._revision);
  assert.notEqual(result.revision, current._revision);
});

test('shared MCP reader returns stable slide identity and full manifests', async (t) => {
  const root = fixture(); cleanup(t, root);
  const { readAgentProject } = await import('./project-store.mjs');
  const project = readAgentProject(root);
  assert.equal(project.manifest.custom, 'keep-me');
  assert.equal(project.deck.metadata.author, 'test');
  assert.equal(project.slides[0].directory, 'slides/01-intro');
  assert.equal(project.slides[0].notes, 'opening');
});

test('includes local asset bytes in the project revision', (t) => {
  const root = fixture(); cleanup(t, root);
  const assets = path.join(root, 'assets');
  fs.mkdirSync(assets);
  const asset = path.join(assets, 'chart.png');
  fs.writeFileSync(asset, 'first-version');
  const first = readProjectSnapshot(root)._revision;
  fs.writeFileSync(asset, 'second-version');
  const second = readProjectSnapshot(root)._revision;
  assert.notEqual(first, second);
});
