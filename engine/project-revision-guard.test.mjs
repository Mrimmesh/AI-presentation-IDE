import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeProjectRevision, assertProjectRevision } from './project-revision-guard.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'present-revision-'));
  fs.mkdirSync(path.join(root, 'slides', 'one'), { recursive: true });
  const files = {
    'project.json': { name: 'Test' },
    'deck.json': { slides: [{ id: 'one', directory: 'slides/one' }] },
    'theme.json': { primary: '#fff' },
    'symbols.json': { symbols: [] }
  };
  for (const [file, value] of Object.entries(files)) fs.writeFileSync(path.join(root, file), JSON.stringify(value));
  fs.writeFileSync(path.join(root, 'slides', 'one', 'slide.json'), JSON.stringify({ id: 'one', elements: [] }));
  return root;
}

test('revision is deterministic and changes when a slide changes', (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = computeProjectRevision(root);
  assert.equal(computeProjectRevision(root), first);
  fs.writeFileSync(path.join(root, 'slides', 'one', 'slide.json'), '{"id":"one","elements":[1]}');
  assert.notEqual(computeProjectRevision(root), first);
});

test('stale revision is rejected and exposes the current revision', (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = computeProjectRevision(root);
  fs.writeFileSync(path.join(root, 'theme.json'), '{"primary":"#000"}');
  assert.throws(() => assertProjectRevision(root, first), (error) => error.code === 'PROJECT_CONFLICT' && error.currentRevision === computeProjectRevision(root));
});

test('rejects slide directories that escape project root', (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'deck.json'), JSON.stringify({ slides: [{ id: 'one', directory: '../outside' }] }));
  assert.throws(() => computeProjectRevision(root), /Unsafe slide directory/);
});
