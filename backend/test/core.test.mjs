import assert from 'node:assert/strict';
import test from 'node:test';
import { ProjectError } from '../.build/core/errors.js';
import { hashInputs } from '../.build/core/hash-service.js';
import { parseManifest, parseSlideMetadata } from '../.build/core/manifest.js';
import { ProjectService } from '../.build/core/project-service.js';
import {
  normalizeProjectPath,
  validateSlideFilename,
  validateSlideId,
} from '../.build/core/path-safety.js';
import { SlideService } from '../.build/core/slide-service.js';
import { TemplateService } from '../.build/core/template-service.js';

class MemoryStore {
  files = new Map();
  failRemove = false;

  async readText(path) {
    if (!this.files.has(path)) throw new Error(`Not found: ${path}`);
    return this.files.get(path);
  }

  async writeTextAtomic(path, contents) {
    normalizeProjectPath(path);
    this.files.set(path, contents);
  }

  async exists(path) {
    return [...this.files.keys()].some((entry) => entry === path || entry.startsWith(`${path}/`));
  }

  async listFiles(directory) {
    const prefix = `${directory}/`;
    return [...this.files.keys()]
      .filter((path) => path.startsWith(prefix))
      .map((path) => path.slice(prefix.length))
      .sort();
  }

  async removeFile(path) {
    this.files.delete(path);
  }

  async removeEmptyDirectory(directory) {
    if ([...this.files.keys()].some((path) => path.startsWith(`${directory}/`))) {
      throw new Error('directory is not empty');
    }
  }

  async removeDirectory(directory) {
    if (this.failRemove) throw new Error('simulated delete failure');
    const prefix = `${directory}/`;
    for (const path of this.files.keys()) {
      if (path === directory || path.startsWith(prefix)) this.files.delete(path);
    }
  }

  async seedSlide(id, metadata, sources = {}) {
    await this.writeTextAtomic(`slides/${id}/slide.json`, JSON.stringify(metadata));
    for (const [file, contents] of Object.entries(sources)) {
      await this.writeTextAtomic(`slides/${id}/${file}`, contents);
    }
  }
}

function textSlide(id, title = id) {
  return {
    id,
    type: 'text',
    title,
    notes: '',
    depth: 'core',
    durationSec: null,
    video: null,
    source: 'slide.tex',
    override: null,
  };
}

async function fixtureStore() {
  const store = new MemoryStore();
  const manifest = {
    version: 1,
    title: 'Unit Test Lecture',
    author: 'Tests',
    slides: ['001-title', '002-magnetic-flux'],
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
    },
  };
  await store.writeTextAtomic('slideforge.json', JSON.stringify(manifest));
  await store.seedSlide('001-title', textSlide('001-title', 'Title'), {
    'slide.tex': '\\begin{frame}Title\\end{frame}',
  });
  await store.seedSlide('002-magnetic-flux', textSlide('002-magnetic-flux', 'Flux'), {
    'slide.tex': '\\begin{frame}Flux\\end{frame}',
    'figures/flux.tex': '\\begin{tikzpicture}\\end{tikzpicture}',
    'build/slide.pdf': 'generated output',
  });
  return store;
}

test('project paths reject traversal, absolute paths and Windows separators', () => {
  assert.equal(normalizeProjectPath('slides/001-title/slide.tex'), 'slides/001-title/slide.tex');
  assert.equal(validateSlideId('1000-large-deck'), '1000-large-deck');
  assert.throws(() => validateSlideFilename('bad}.tex'), ProjectError);
  for (const unsafe of [
    '',
    '../private',
    'slides/../private',
    '/etc/passwd',
    'C:/private',
    'slides\\file.tex',
    'slides//file.tex',
    'slides/001-title/aux.txt',
    'slides/001-title/name:stream',
    'slides/001-title/trailing./file.tex',
  ]) {
    assert.throws(() => normalizeProjectPath(unsafe), ProjectError);
  }
});

test('manifest and slide metadata reject inconsistent and unsafe values', () => {
  const manifest = {
    version: 1,
    title: 'Lecture',
    author: '',
    slides: ['001-title'],
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
    },
  };
  assert.throws(() => parseManifest(JSON.stringify({
    ...manifest,
    slides: ['../outside'],
  })), (error) => error instanceof ProjectError && error.code === 'INVALID_PROJECT');
  assert.throws(() => parseManifest(JSON.stringify({
    ...manifest,
    unexpected: true,
  })), ProjectError);
  assert.throws(() => parseSlideMetadata(JSON.stringify({
    ...textSlide('001-title'),
    source: '../outside.tex',
  }), '001-title'), ProjectError);
});

test('project service reads manifest and slide summaries in manifest order', async () => {
  const store = await fixtureStore();
  const project = await new ProjectService(store).open();
  assert.deepEqual(project.slides.map((slide) => slide.id), ['001-title', '002-magnetic-flux']);
  assert.equal(project.slides[1].status, 'never-built');
  assert.equal(project.slides[1].pageCount, null);
});

test('opening a project fails clearly when a referenced source file is missing', async () => {
  const store = await fixtureStore();
  store.files.delete('slides/002-magnetic-flux/slide.tex');
  await assert.rejects(
    () => new ProjectService(store).open(),
    (error) => error instanceof ProjectError && error.code === 'INVALID_SLIDE',
  );
});

test('slide creation inserts at the requested position and creates source files', async () => {
  const store = await fixtureStore();
  const project = new ProjectService(store);
  const slides = new SlideService(project, store);
  const created = await slides.create('text', 'A New Idea', '001-title');
  assert.equal(created.id, '003-a-new-idea');
  assert.deepEqual((await project.readManifest()).slides, [
    '001-title',
    '003-a-new-idea',
    '002-magnetic-flux',
  ]);
  assert.equal(await store.readText('slides/003-a-new-idea/slide.tex'), '');
});

test('failed slide creation keeps partial source visible instead of deleting concurrent data', async () => {
  const store = await fixtureStore();
  const writeTextAtomic = store.writeTextAtomic.bind(store);
  store.writeTextAtomic = async (path, contents) => {
    if (path === 'slideforge.json') throw new Error('simulated manifest write failure');
    return writeTextAtomic(path, contents);
  };
  await assert.rejects(
    () => new SlideService(new ProjectService(store), store).create('text', 'New Concept'),
    (error) => error instanceof ProjectError && /incomplete files/.test(error.message),
  );
  assert.equal(await store.readText('slides/003-new-concept/slide.tex'), '');
  assert.deepEqual(
    JSON.parse(await store.readText('slideforge.json')).slides,
    ['001-title', '002-magnetic-flux'],
  );
});

test('duplicate copies authored nested source but does not copy stale build output', async () => {
  const store = await fixtureStore();
  const project = new ProjectService(store);
  const duplicate = await new SlideService(project, store).duplicate('002-magnetic-flux');
  assert.equal(duplicate.id, '003-flux-copy');
  assert.equal(
    await store.readText('slides/003-flux-copy/figures/flux.tex'),
    '\\begin{tikzpicture}\\end{tikzpicture}',
  );
  assert.equal(await store.exists('slides/003-flux-copy/build'), false);
});

test('duplicating a verified video resets verification because outputs are not copied', async () => {
  const store = await fixtureStore();
  const manifest = JSON.parse(await store.readText('slideforge.json'));
  manifest.slides.push('003-coil-demo');
  await store.writeTextAtomic('slideforge.json', JSON.stringify(manifest));
  await store.seedSlide('003-coil-demo', {
    id: '003-coil-demo',
    type: 'video',
    title: 'Coil Demo',
    notes: '',
    depth: 'core',
    durationSec: 10,
    video: null,
    scene: 'scene.py',
    sceneClass: 'CoilDemo',
    caption: 'Moving magnet',
    verified: true,
  }, {
    'scene.py': 'class CoilDemo: pass',
    'build/scene.high.mp4': 'generated output',
  });
  const duplicate = await new SlideService(
    new ProjectService(store),
    store,
  ).duplicate('003-coil-demo');
  assert.equal(duplicate.verified, false);
  assert.equal(await store.readText('slides/004-coil-demo-copy/scene.py'), 'class CoilDemo: pass');
  assert.equal(await store.exists('slides/004-coil-demo-copy/build'), false);
});

test('slide patches validate and persist metadata', async () => {
  const store = await fixtureStore();
  const slideService = new SlideService(new ProjectService(store), store);
  const updated = await slideService.patch('001-title', { title: 'Opening', depth: 'deep-dive' });
  assert.equal(updated.title, 'Opening');
  assert.equal(updated.depth, 'deep-dive');
  assert.throws(
    () => normalizeProjectPath('../override.tex'),
    (error) => error instanceof ProjectError && error.code === 'INVALID_PATH',
  );
  await assert.rejects(() => slideService.patch('001-title', { title: '  ' }), ProjectError);
});

test('reorder requires every project slide exactly once', async () => {
  const store = await fixtureStore();
  const slideService = new SlideService(new ProjectService(store), store);
  await slideService.reorder(['002-magnetic-flux', '001-title']);
  assert.deepEqual(
    (await new ProjectService(store).readManifest()).slides,
    ['002-magnetic-flux', '001-title'],
  );
  await assert.rejects(() => slideService.reorder(['001-title']), ProjectError);
  await assert.rejects(() => slideService.reorder(['001-title', '001-title']), ProjectError);
});

test('failed slide directory deletion restores the manifest order', async () => {
  const store = await fixtureStore();
  store.failRemove = true;
  const slideService = new SlideService(new ProjectService(store), store);
  await assert.rejects(() => slideService.delete('001-title'), /simulated delete failure/);
  assert.deepEqual(
    (await new ProjectService(store).readManifest()).slides,
    ['001-title', '002-magnetic-flux'],
  );
});

test('text wrapper references project template, optional override, source and figures', async () => {
  const store = await fixtureStore();
  const project = new ProjectService(store);
  const slides = new SlideService(project, store);
  const metadata = await slides.create('text', 'With Override');
  const slide = await project.readSlide(metadata.id);
  const wrapper = new TemplateService().createTextWrapper({
    ...slide,
    override: 'override.tex',
  });
  assert.match(wrapper, /\\documentclass\[aspectratio=169\]\{beamer\}/);
  assert.match(wrapper, /\\input\{template\/preamble\.tex\}/);
  assert.match(wrapper, /\\input\{slides\/003-with-override\/override\.tex\}/);
  assert.match(wrapper, /\\graphicspath\{\{slides\/003-with-override\/build\/figures\/\}\}/);
  assert.match(wrapper, /\\input\{slides\/003-with-override\/slide\.tex\}/);
});

test('input hash is stable across object insertion order and changes with source', async () => {
  const first = await hashInputs({ 'slide.tex': 'frame', 'figures/a.tex': 'figure' });
  const reordered = await hashInputs({ 'figures/a.tex': 'figure', 'slide.tex': 'frame' });
  const changed = await hashInputs({ 'slide.tex': 'updated', 'figures/a.tex': 'figure' });
  assert.equal(first, reordered);
  assert.notEqual(first, changed);
  assert.match(first, /^[a-f0-9]{64}$/);
  await assert.rejects(() => hashInputs({ '../outside.tex': 'not project input' }), ProjectError);
});

test('slide id generation continues with four-digit prefixes after 999 slides', async () => {
  const store = new MemoryStore();
  const manifest = {
    version: 1,
    title: 'Large deck',
    author: '',
    slides: Array.from({ length: 999 }, (_, index) =>
      `${String(index + 1).padStart(3, '0')}-slide-${index + 1}`),
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
    },
  };
  await store.writeTextAtomic('slideforge.json', JSON.stringify(manifest));
  const slide = await new SlideService(new ProjectService(store), store).create('text', 'The Thousandth');
  assert.equal(slide.id, '1000-the-thousandth');
});
