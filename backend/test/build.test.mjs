import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { createServer } from '../.build/server/app.js';
import { EventHub } from '../.build/server/event-hub.js';
import { DiagnosticStore } from '../.build/core/diagnostic-store.js';
import { BuildService } from '../.build/core/build-service.js';
import { JobQueue } from '../.build/core/job-queue.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { ProjectService } from '../.build/core/project-service.js';
import { SlideService } from '../.build/core/slide-service.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

const noTools = {
  latex: { found: false, version: null, path: null },
  python: { found: false, version: null, path: null },
  manim: { found: false, version: null, path: null },
  ffmpeg: { found: false, version: null, path: null },
};

async function waitForJob(app, id) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const response = await app.inject({ method: 'GET', url: `/api/jobs/${id}` });
    assert.equal(response.statusCode, 200, response.body);
    const job = response.json();
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await setTimeout(25);
  }
  assert.fail(`Job ${id} did not finish in time.`);
}

async function startBuild(app, payload) {
  const response = await app.inject({ method: 'POST', url: '/api/builds', payload });
  assert.equal(response.statusCode, 202, response.body);
  return response.json();
}

test('mock build-all generates labelled PDFs, video artifacts, diagnostics, and cache status', async (t) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-build-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const projectPath = path.join(temporaryDirectory, 'demo-lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });

  const events = new EventHub();
  const app = await createServer({
    projectPath,
    builderMode: 'mock',
    detectTools: async () => noTools,
    events,
    logger: false,
  });

  test('verification is bound to the named scene path and scene class', async (t) => {
    const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-video-hash-'));
    t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
    const projectPath = path.join(temporaryDirectory, 'demo-lecture');
    await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
    const store = await NodeProjectStore.open(projectPath);
    const project = new ProjectService(store);
    const slides = new SlideService(project, store);
    const queue = new JobQueue(() => {});
    const builds = new BuildService(project, store, queue, new DiagnosticStore(), projectPath, 'mock', () => {});
    t.after(() => queue.close());

    const low = await builds.renderVideo('004-coil-demo', 'low');
    await waitForQueue(queue, low.id);
    let slide = await slides.markVideoVerified('004-coil-demo', true);
    assert.equal(slide.verified, true);

    const metadataPath = 'slides/004-coil-demo/slide.json';
    const metadata = JSON.parse(await store.readText(metadataPath));
    const scene = await store.readText(`slides/004-coil-demo/${metadata.scene}`);
    await store.writeTextAtomic('slides/004-coil-demo/renamed-scene.py', scene);
    metadata.scene = 'renamed-scene.py';
    await store.writeTextAtomic(metadataPath, JSON.stringify(metadata, null, 2));
    slide = await project.readSlide('004-coil-demo');
    assert.equal(slide.verified, false);
    await assert.rejects(
      () => slides.markVideoVerified('004-coil-demo', true),
      (error) => error.code === 'stale_render',
    );

    const newLow = await builds.renderVideo('004-coil-demo', 'low');
    await waitForQueue(queue, newLow.id);
    slide = await slides.markVideoVerified('004-coil-demo', true);
    assert.equal(slide.verified, true);
    slide = await slides.patch('004-coil-demo', { sceneClass: 'UpdatedScene' });
    assert.equal(slide.verified, false);
  });

  test('queued high video render rechecks verification at job start', async (t) => {
    const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-video-queued-'));
    t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
    const projectPath = path.join(temporaryDirectory, 'demo-lecture');
    await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
    const store = await NodeProjectStore.open(projectPath);
    const project = new ProjectService(store);
    const slides = new SlideService(project, store);
    const queue = new JobQueue(() => {});
    const builds = new BuildService(project, store, queue, new DiagnosticStore(), projectPath, 'mock', () => {});
    t.after(() => queue.close());

    const low = await builds.renderVideo('004-coil-demo', 'low');
    await waitForQueue(queue, low.id);
    await slides.markVideoVerified('004-coil-demo', true);

    let releaseBlocker;
    const blocker = queue.enqueue({
      kind: 'render-video',
      slideId: '005-blocker',
      quality: 'low',
      lane: 'manim',
      run: () => new Promise((resolve) => { releaseBlocker = resolve; }),
    });
    await waitFor(
      () => queue.get(blocker.id).status === 'running' && releaseBlocker,
      'Manim lane blocker did not start',
    );
    const high = await builds.renderVideo('004-coil-demo', 'high');
    assert.equal(queue.get(high.id).status, 'queued');
    await store.writeTextAtomic('slides/004-coil-demo/scene.py', 'class ChangedAfterQueue: pass\n');
    releaseBlocker();

    const finished = await waitForQueue(queue, high.id);
    assert.equal(finished.status, 'failed');
    assert.equal(finished.errorCode, 'not_verified');
    assert.equal(await store.exists('slides/004-coil-demo/build/scene.high.mp4'), false);
  });

  async function waitForQueue(queue, id) {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const job = queue.get(id);
      if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
      await setTimeout(25);
    }
    assert.fail(`Job ${id} did not finish in time.`);
  }

  async function waitFor(predicate, message) {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await setTimeout(10);
    }
    assert.fail(message);
  }
  t.after(() => app.close());

  const diagnostics = await app.inject({ method: 'GET', url: '/api/diagnostics' });
  assert.equal(diagnostics.statusCode, 200);
  assert.equal(diagnostics.json().diagnostics[0].source, 'toolchain');
  assert.match(diagnostics.json().diagnostics[0].message, /Mock builder is active/);

  const allJob = await startBuild(app, { scope: 'all' });
  assert.equal(allJob.kind, 'build-all');
  const finished = await waitForJob(app, allJob.id);
  assert.equal(finished.status, 'succeeded');

  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.ok(project.json().slides.every((slide) => slide.status === 'ready'));

  const metadata = JSON.parse(
    await readFile(path.join(projectPath, 'slides/003-faradays-law/slide.json'), 'utf8'),
  );
  const source = await readFile(path.join(projectPath, 'slides/003-faradays-law', metadata.source), 'utf8');
  const expectedPages = 1 + [...source.matchAll(/\\pause\b/g)].length;
  const pdfResponse = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/slide.pdf',
  });
  const pdf = await PDFDocument.load(pdfResponse.rawPayload);
  assert.equal(pdf.getPageCount(), expectedPages);

  const buildMetadata = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/meta.json',
  });
  assert.equal(buildMetadata.statusCode, 200);
  assert.equal(buildMetadata.json().builderMode, 'mock');
  assert.equal(buildMetadata.json().pageCount, expectedPages);

  const videoResponse = await app.inject({
    method: 'GET',
    url: '/artifacts/004-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=0-11' },
  });
  assert.equal(videoResponse.statusCode, 206);
  assert.equal(videoResponse.headers['content-range'].startsWith('bytes 0-11/'), true);
  assert.equal(videoResponse.rawPayload.subarray(4, 8).toString('ascii'), 'ftyp');

  const poster = await app.inject({
    method: 'GET',
    url: '/artifacts/004-coil-demo/build/poster.png',
  });
  assert.deepEqual(poster.rawPayload.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  const initialBuiltAt = buildMetadata.json().builtAt;
  const cacheJob = await startBuild(app, { scope: 'slide', slideId: '003-faradays-law' });
  assert.equal((await waitForJob(app, cacheJob.id)).status, 'succeeded');
  const cachedMetadata = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/meta.json',
  });
  assert.equal(cachedMetadata.json().builtAt, initialBuiltAt);

  const changedSource = `${source}\n\\pause\n`;
  const write = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: `slides/003-faradays-law/${metadata.source}`,
      content: changedSource,
    },
  });
  assert.equal(write.statusCode, 200);
  const staleProject = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(
    staleProject.json().slides.find((slide) => slide.id === '003-faradays-law').status,
    'stale',
  );

  const rebuildJob = await startBuild(app, { scope: 'slide', slideId: '003-faradays-law' });
  assert.equal((await waitForJob(app, rebuildJob.id)).status, 'succeeded');
  const rebuilt = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/meta.json',
  });
  assert.equal(rebuilt.json().pageCount, expectedPages + 1);

  const realBuilderApp = await createServer({
    projectPath,
    builderMode: 'real',
    detectTools: async () => noTools,
    logger: false,
  });
  t.after(() => realBuilderApp.close());
  const realBuilderProject = await realBuilderApp.inject({ method: 'GET', url: '/api/project' });
  assert.ok(realBuilderProject.json().slides.every((slide) => slide.status === 'stale'));
});
