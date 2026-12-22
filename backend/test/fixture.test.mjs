import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { ProjectService } from '../.build/core/project-service.js';

const root = fileURLToPath(new URL('../../fixtures/demo-lecture/', import.meta.url));

test('demo lecture has six ordered slides with source files separated from build output', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, 'slideforge.json'), 'utf8'));
  assert.equal(manifest.slides.length, 6);
  assert.equal(manifest.slides[0], '001-title');
  assert.equal(manifest.slides.at(-1), '006-summary');

  const metadata = await Promise.all(manifest.slides.map(async (id) => {
    const directory = path.join(root, 'slides', id);
    const slide = JSON.parse(await readFile(path.join(directory, 'slide.json'), 'utf8'));
    assert.equal(slide.id, id);
    if (slide.type === 'text') {
      await readFile(path.join(directory, slide.source), 'utf8');
      if (slide.override) await readFile(path.join(directory, slide.override), 'utf8');
    } else {
      await readFile(path.join(directory, slide.scene), 'utf8');
    }
    return slide;
  }));
  assert.equal(metadata.filter((slide) => slide.type === 'video').length, 1);
  assert.equal(metadata.find((slide) => slide.id === '004-coil-demo').verified, false);

  const magneticFigure = await readFile(
    path.join(root, 'slides/002-magnetic-flux/figures/flux.tex'),
    'utf8',
  );
  const dataFigure = await readFile(
    path.join(root, 'slides/003-faradays-law/figures/induced-voltage.py'),
    'utf8',
  );
  assert.match(magneticFigure, /tikzpicture/);
  assert.match(dataFigure, /FIG_OUT/);
  const sourceFiles = await readdir(path.join(root, 'slides/004-coil-demo'));
  assert.ok(sourceFiles.includes('scene.py'));
  assert.ok(!sourceFiles.includes('build'));
});

test('project service opens the checked-in demo lecture fixture from disk', async () => {
  const store = await NodeProjectStore.open(root);
  const project = await new ProjectService(store).open();
  assert.equal(project.manifest.title, 'Electromagnetic Induction');
  assert.equal(project.slides.length, 6);
  assert.equal(project.slides[3].type, 'video');
});
