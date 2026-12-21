import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const validator = fileURLToPath(new URL('../validate-project.mjs', import.meta.url));

function createProject(t, { slides, slideFiles = {} }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'present-validator-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  fs.writeFileSync(path.join(directory, 'deck.json'), JSON.stringify({ slides }));
  fs.writeFileSync(path.join(directory, 'project.json'), JSON.stringify({
    name: 'Validator fixture',
    format: 'present-project',
  }));
  fs.writeFileSync(path.join(directory, 'theme.json'), JSON.stringify({ name: 'Fixture' }));
  fs.writeFileSync(path.join(directory, 'symbols.json'), JSON.stringify({ symbols: [] }));
  for (const [slideDirectory, slide] of Object.entries(slideFiles)) {
    const fullDirectory = path.join(directory, slideDirectory);
    fs.mkdirSync(fullDirectory, { recursive: true });
    fs.writeFileSync(path.join(fullDirectory, 'slide.json'), JSON.stringify(slide));
  }
  return directory;
}

function runValidator(projectDirectory) {
  return spawnSync(process.execPath, [validator], {
    encoding: 'utf8',
    env: { ...process.env, PRESENT_PROJECT_DIR: projectDirectory },
  });
}

const validSlide = {
  title: 'A valid slide',
  elements: [{ id: 'headline', type: 'title', x: 10, y: 10, w: 80, h: 20, text: 'Hello' }],
};

test('accepts a valid project in an isolated temporary directory', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: { 'slides/intro': validSlide },
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    project: projectDirectory,
    slides: 1,
    valid: true,
    errors: 0,
    warnings: 0,
    issues: [],
  });
});

test('reports duplicate slide identifiers', (t) => {
  const projectDirectory = createProject(t, {
    slides: [
      { id: 'intro', directory: 'slides/intro' },
      { id: 'intro', directory: 'slides/intro' },
    ],
    slideFiles: { 'slides/intro': validSlide },
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.valid, false);
  assert.ok(report.issues.some((issue) => issue.message.startsWith('Duplicate slide id:')));
});

test('reports invalid element geometry', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: {
      'slides/intro': {
        ...validSlide,
        elements: [{ ...validSlide.elements[0], w: 'wide' }],
      },
    },
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.valid, false);
  assert.ok(report.issues.some((issue) => issue.message === 'Geometry must contain numeric x, y, w, h'));
});

test('rejects slide directories that escape the project root', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'outside', directory: '../outside' }],
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.valid, false);
  assert.ok(report.issues.some((issue) => issue.message.includes('directory escapes project root')));
});

test('rejects rendered media paths outside the project assets directory', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: { 'slides/intro': { ...validSlide, renderedMedia: '../private.mp4' } },
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(report.issues.some((issue) => issue.message === 'Rendered media must reference a project asset filename'));
});

test('reports missing rendered media assets', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: { 'slides/intro': { ...validSlide, renderedMedia: 'render.mp4' } },
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(report.issues.some((issue) => issue.message === 'Missing rendered media asset: render.mp4'));
});

test('accepts a rendered media file inside the project assets directory', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: { 'slides/intro': { ...validSlide, renderedMedia: 'render.mp4' } },
  });
  fs.mkdirSync(path.join(projectDirectory, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(projectDirectory, 'assets', 'render.mp4'), 'video');

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 0, result.stderr);
});

test('accepts source code stored in a project file', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: { 'slides/intro': { ...validSlide, sourceFile: 'main.py', sourceLanguage: 'python' } },
  });
  fs.writeFileSync(path.join(projectDirectory, 'slides', 'intro', 'main.py'), 'print("hello")');

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 0, result.stderr);
});

test('rejects source paths outside the slide directory', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: { 'slides/intro': { ...validSlide, sourceFile: '../main.py' } },
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(report.issues.some((issue) => issue.message === 'Source file must be a supported filename inside its slide directory'));
});

test('reports a missing source file', (t) => {
  const projectDirectory = createProject(t, {
    slides: [{ id: 'intro', directory: 'slides/intro' }],
    slideFiles: { 'slides/intro': { ...validSlide, sourceFile: 'main.py' } },
  });

  const result = runValidator(projectDirectory);

  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(report.issues.some((issue) => issue.message === 'Missing source file: main.py'));
});
