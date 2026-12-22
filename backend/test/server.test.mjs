import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse as parseYaml } from 'yaml';
import { createServer } from '../.build/server/app.js';
import { EventHub } from '../.build/server/event-hub.js';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const openApi = parseYaml(await readFile(path.join(repositoryRoot, 'contract/openapi.yaml'), 'utf8'));
const manifestSchema = JSON.parse(
  await readFile(path.join(repositoryRoot, 'contract/schemas/slideforge.schema.json'), 'utf8'),
);
const slideSchema = JSON.parse(
  await readFile(path.join(repositoryRoot, 'contract/schemas/slide.schema.json'), 'utf8'),
);
const apiSchemas = structuredClone(openApi.components.schemas);

function rewriteReferences(value) {
  if (Array.isArray(value)) return value.map(rewriteReferences);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [
    key,
    key === '$ref' && typeof child === 'string'
      ? child
        .replace('#/components/schemas/', '#/$defs/')
        .replace(
          './schemas/slideforge.schema.json',
          'https://slideforge.local/contract/schemas/slideforge.schema.json',
        )
      : rewriteReferences(child),
  ]));
}

for (const [name, schema] of Object.entries(apiSchemas)) {
  apiSchemas[name] = rewriteReferences(schema);
}

const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
ajv.addSchema(manifestSchema);
ajv.addSchema(slideSchema);
const validators = new WeakMap();

function operationFor(method, url) {
  const actualPath = url.split('?')[0];
  const methodKey = method.toLowerCase();
  const match = Object.keys(openApi.paths).find((template) => {
    if (!openApi.paths[template][methodKey]) return false;
    const segments = template.split('/').map((segment) =>
      segment.startsWith('{') && segment.endsWith('}')
        ? '[^/]+'
        : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    );
    return new RegExp(`^${segments.join('/')}$`).test(actualPath);
  });
  assert.ok(match, `OpenAPI path not found for ${method} ${actualPath}`);
  const operation = openApi.paths[match][methodKey];
  assert.ok(operation, `OpenAPI method not found for ${method} ${actualPath}`);
  return operation;
}

function responseSchemaFor(operation, statusCode) {
  let response = operation.responses[String(statusCode)] ?? operation.responses.default;
  assert.ok(response, `OpenAPI response missing for status ${statusCode}`);
  if (response.$ref) {
    const [, section, name] = response.$ref.match(/^#\/components\/([^/]+)\/([^/]+)$/) ?? [];
    assert.ok(section && name, `Unsupported OpenAPI response reference: ${response.$ref}`);
    response = openApi.components[section][name];
  }
  return response.content?.['application/json']?.schema;
}

function validateResponseSchema(schema, body, method, url, statusCode) {
  if (!schema) return;
  let validate = validators.get(schema);
  if (!validate) {
    validate = ajv.compile({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $defs: apiSchemas,
      allOf: [rewriteReferences(schema)],
    });
    validators.set(schema, validate);
  }
  assert.equal(
    validate(body),
    true,
    `${method} ${url} ${statusCode} violates OpenAPI: ${ajv.errorsText(validate.errors)}`,
  );
}

const noTools = {
  latex: { found: false, version: null, path: null },
  python: { found: false, version: null, path: null },
  manim: { found: false, version: null, path: null },
  ffmpeg: { found: false, version: null, path: null },
};

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-api-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function makeApp(t, options = {}) {
  const app = await createServer({
    logger: false,
    detectTools: async () => noTools,
    ...options,
  });
  const originalInject = app.inject.bind(app);
  app.inject = async (requestOptions) => {
    const response = await originalInject(requestOptions);
    if (response.headers['content-type']?.includes('application/json')) {
      const method = requestOptions.method ?? 'GET';
      const url = typeof requestOptions === 'string' ? requestOptions : requestOptions.url;
      const operation = operationFor(method, url);
      validateResponseSchema(
        responseSchemaFor(operation, response.statusCode),
        response.json(),
        method,
        url,
        response.statusCode,
      );
    }
    return response;
  };
  t.after(() => app.close());
  return app;
}

async function createProject(app, directory) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/project/create',
    payload: { path: directory, title: 'API test lecture' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

async function waitForJob(app, id) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const response = await app.inject({ method: 'GET', url: `/api/jobs/${id}` });
    assert.equal(response.statusCode, 200, response.body);
    const job = response.json();
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await setTimeout(10);
  }
  assert.fail(`Job ${id} did not finish in time.`);
}

test('health reports toolchain and selects mock mode when tools are missing', async (t) => {
  const app = await makeApp(t);
  const response = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    builderMode: 'mock',
    builderModeReason: 'Auto mode uses mock until real builders are implemented.',
    tools: noTools,
  });
});

test('auto builder mode stays mock even when every tool is detected', async (t) => {
  const allTools = Object.fromEntries(
    Object.keys(noTools).map((name) => [name, { found: true, version: 'test', path: name }]),
  );
  const app = await makeApp(t, { detectTools: async () => allTools });
  const response = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(response.json().builderMode, 'mock');
  assert.match(response.json().builderModeReason, /until real builders are implemented/);
});

test('project, file, and slide routes preserve the contract shapes and reject traversal', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  const unopened = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(unopened.statusCode, 409);
  assert.equal(unopened.json().error.code, 'PROJECT_NOT_OPEN');

  const initial = await createProject(app, path.join(directory, 'lecture'));
  assert.deepEqual(initial.manifest.slides, []);

  const malformedJson = await app.inject({
    method: 'PUT',
    url: '/api/files',
    headers: { 'content-type': 'application/json' },
    payload: '{',
  });

  test('REST file routes reject symlink targets inside a project', async (t) => {
    const app = await makeApp(t);
    const directory = await temporaryDirectory(t);
    const projectPath = path.join(directory, 'lecture');
    await createProject(app, projectPath);
    const created = await app.inject({
      method: 'POST',
      url: '/api/slides',
      payload: { type: 'text', title: 'Symlink test' },
    });
    const slideId = created.json().id;
    const outside = path.join(directory, 'outside.txt');
    await writeFile(outside, 'private');
    try {
      await symlink(outside, path.join(projectPath, 'slides', slideId, 'private.txt'));
    } catch (error) {
      if (error?.code === 'EPERM' || error?.code === 'EACCES' || error?.code === 'ENOSYS' || error?.code === 'EINVAL') {
        t.skip(`The OS did not permit creating the symlink fixture (${error.code}).`);
        return;
      }
      throw error;
    }

    const read = await app.inject({
      method: 'GET',
      url: `/api/files?path=${encodeURIComponent(`slides/${slideId}/private.txt`)}`,
    });
    assert.equal(read.statusCode, 400);
    assert.equal(read.json().error.code, 'INVALID_PATH');
    const write = await app.inject({
      method: 'PUT',
      url: '/api/files',
      payload: { path: `slides/${slideId}/private.txt`, content: 'overwrite' },
    });
    assert.equal(write.statusCode, 400);
    assert.equal(write.json().error.code, 'INVALID_PATH');
    assert.equal(await readFile(outside, 'utf8'), 'private');
  });
  assert.equal(malformedJson.statusCode, 400);

  const invalidManifest = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: 'slideforge.json', content: '{"version": 1}' },
  });
  assert.equal(invalidManifest.statusCode, 400);
  const stillOpen = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(stillOpen.json().manifest.title, 'API test lecture');

  const reopened = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: path.join(directory, 'lecture') },
  });
  assert.equal(reopened.statusCode, 200);

  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'text', title: 'Changing flux' },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().id, '001-changing-flux');

  const invalidSlide = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: 'slides/001-changing-flux/slide.json',
      content: '{"id":"001-changing-flux"}',
    },
  });
  assert.equal(invalidSlide.statusCode, 400);

  const write = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: 'slides/001-changing-flux/slide.tex', content: '\\begin{frame}Flux\\end{frame}' },
  });
  assert.deepEqual(write.json(), {
    path: 'slides/001-changing-flux/slide.tex',
    written: true,
  });
  const read = await app.inject({
    method: 'GET',
    url: '/api/files?path=slides%2F001-changing-flux%2Fslide.tex',
  });
  assert.equal(read.json().content, '\\begin{frame}Flux\\end{frame}');

  const traversal = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: '../outside.txt', content: 'must not escape' },
  });
  assert.equal(traversal.statusCode, 400);
  assert.equal(traversal.json().error.code, 'INVALID_PATH');

  const tree = await app.inject({ method: 'GET', url: '/api/files/tree' });
  assert.equal(tree.statusCode, 200);
  assert.equal(tree.json().tree.type, 'directory');
  assert.ok(tree.json().tree.children.some((node) => node.name === 'slides'));

  const patch = await app.inject({
    method: 'PATCH',
    url: '/api/slides/001-changing-flux',
    payload: { depth: 'deep-dive', notes: 'Show the sign convention.' },
  });
  assert.equal(patch.statusCode, 200);
  assert.equal(patch.json().depth, 'deep-dive');

  const second = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'text', title: 'Summary', afterId: '001-changing-flux' },
  });
  assert.equal(second.json().id, '002-summary');

  const order = await app.inject({
    method: 'PUT',
    url: '/api/slides/order',
    payload: { ids: ['002-summary', '001-changing-flux'] },
  });
  assert.deepEqual(order.json().slides.map((slide) => slide.id), [
    '002-summary',
    '001-changing-flux',
  ]);
  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.deepEqual(project.json().manifest.slides, ['002-summary', '001-changing-flux']);

  const diagnostics = await app.inject({
    method: 'GET',
    url: '/api/diagnostics?slideId=001-changing-flux',
  });
  assert.equal(diagnostics.json().diagnostics[0].source, 'toolchain');
  assert.equal(diagnostics.json().diagnostics[0].severity, 'info');

  const duplicate = await app.inject({
    method: 'POST',
    url: '/api/slides/001-changing-flux/duplicate',
  });
  assert.equal(duplicate.statusCode, 201);
  assert.equal(duplicate.json().id, '003-changing-flux-copy');

  const removed = await app.inject({
    method: 'DELETE',
    url: '/api/slides/002-summary',
  });
  assert.equal(removed.statusCode, 204);
  const manifest = JSON.parse(await readFile(path.join(directory, 'lecture', 'slideforge.json'), 'utf8'));
  assert.deepEqual(manifest.slides, ['001-changing-flux', '003-changing-flux-copy']);
});

test('build, job, and diagnostic routes return their contract shapes', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  await createProject(app, path.join(directory, 'lecture'));
  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'text', title: 'A mock build' },
  });
  assert.equal(created.statusCode, 201);

  const accepted = await app.inject({
    method: 'POST',
    url: '/api/builds',
    payload: { scope: 'slide', slideId: created.json().id },
  });
  assert.equal(accepted.statusCode, 202);
  assert.equal(accepted.json().kind, 'build-slide');
  assert.equal((await waitForJob(app, accepted.json().id)).status, 'succeeded');

  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(project.json().slides[0].status, 'ready');
  assert.equal(project.json().slides[0].pageCount, 1);
  const metadata = await app.inject({
    method: 'GET',
    url: `/artifacts/${created.json().id}/build/meta.json`,
  });
  assert.equal(metadata.statusCode, 200);
  assert.equal(metadata.json().builderMode, 'mock');
  const jobs = await app.inject({ method: 'GET', url: '/api/jobs' });
  assert.equal(jobs.json().jobs[0].status, 'succeeded');
  const diagnostics = await app.inject({
    method: 'GET',
    url: `/api/diagnostics?slideId=${created.json().id}`,
  });
  assert.equal(diagnostics.json().diagnostics[0].source, 'toolchain');
});

test('project open does not replace the active project when validation fails', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  const projectPath = path.join(directory, 'lecture');
  await createProject(app, projectPath);

  const failedOpen = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: path.join(directory, 'missing-project') },
  });
  assert.equal(failedOpen.statusCode, 404);
  const current = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(current.json().manifest.title, 'API test lecture');
});

test('deferred export endpoints return contract-shaped errors', async (t) => {
  const app = await makeApp(t);
  const requests = [
    { method: 'POST', url: '/api/export/pdf' },
    { method: 'GET', url: '/api/export/latest.pdf' },
  ];

  for (const request of requests) {
    const response = await app.inject(request);
    assert.equal(response.statusCode, 501, request.url);
    assert.equal(response.json().error.code, 'FEATURE_NOT_IMPLEMENTED');
  }
});

test('video verification gates high rendering and source writes reset verification', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  await createProject(app, directory);
  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'video', title: 'Coil demo' },
  });
  assert.equal(created.statusCode, 201);
  const slideId = created.json().id;

  const before = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/verify`,
    payload: { verified: true },
  });
  assert.equal(before.statusCode, 409);
  assert.equal(before.json().error.code, 'NOT_RENDERED');

  const highBefore = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'high' },
  });
  assert.equal(highBefore.statusCode, 409);
  assert.equal(highBefore.json().error.code, 'not_verified');

  const low = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'low' },
  });
  assert.equal(low.statusCode, 202);
  assert.equal((await waitForJob(app, low.json().id)).status, 'succeeded');

  const staleSource = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: `slides/${slideId}/scene.py`,
      content: 'class ChangedBeforeVerify: pass\n',
    },
  });
  assert.equal(staleSource.statusCode, 200);
  const staleVerify = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/verify`,
    payload: { verified: true },
  });
  assert.equal(staleVerify.statusCode, 409);
  assert.equal(staleVerify.json().error.code, 'stale_render');

  const freshLow = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'low' },
  });
  assert.equal((await waitForJob(app, freshLow.json().id)).status, 'succeeded');
  const verified = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/verify`,
    payload: { verified: true },
  });
  assert.equal(verified.statusCode, 200);
  assert.equal(verified.json().verified, true);

  const high = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'high' },
  });
  assert.equal(high.statusCode, 202);

  const source = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: `slides/${slideId}/scene.py`,
      content: 'class ChangedScene: pass\n',
    },
  });
  assert.equal(source.statusCode, 200);
  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(
    project.json().slides.find((slide) => slide.id === slideId).verified,
    false,
  );
});

test('artifact route serves safe byte ranges and rejects unsatisfiable ranges', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  await createProject(app, directory);
  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'video', title: 'Coil demo' },
  });
  assert.equal(created.json().id, '001-coil-demo');
  const artifactDirectory = path.join(directory, 'slides', '001-coil-demo', 'build');
  await mkdir(artifactDirectory, { recursive: true });
  const video = Buffer.from([0, 1, 2, 3, 4, 5]);
  await writeFile(path.join(artifactDirectory, 'scene.low.mp4'), video);

  const partial = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=2-4' },
  });
  assert.equal(partial.statusCode, 206);
  assert.equal(partial.headers['content-range'], 'bytes 2-4/6');
  assert.equal(partial.headers['accept-ranges'], 'bytes');
  assert.deepEqual(partial.rawPayload, video.subarray(2, 5));

  const suffix = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=-2' },
  });
  assert.equal(suffix.statusCode, 206);
  assert.deepEqual(suffix.rawPayload, video.subarray(4));

  const invalid = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=9-' },
  });
  assert.equal(invalid.statusCode, 416);
  assert.equal(invalid.headers['content-range'], 'bytes */6');
});

test('event stream emits named JSON events and releases listeners on disconnect', async (t) => {
  const events = new EventHub();
  const app = await makeApp(t, { events });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const controller = new AbortController();
  t.after(async () => {
    controller.abort();
  });
  const response = await fetch(`${address}/api/events`, { signal: controller.signal });
  assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const connected = await reader.read();
  assert.match(decoder.decode(connected.value), /: connected/);

  events.emit('file.changed', { path: 'slides/001-title/slide.tex', origin: 'external' });
  const message = await reader.read();
  assert.match(decoder.decode(message.value), /event: file\.changed/);
  assert.match(decoder.decode(message.value), /"origin":"external"/);

  controller.abort();
  await reader.cancel().catch(() => undefined);
  const deadline = Date.now() + 1_000;
  while (events.subscriberCount > 0 && Date.now() < deadline) {
    await setTimeout(10);
  }
  assert.equal(events.subscriberCount, 0);
});
