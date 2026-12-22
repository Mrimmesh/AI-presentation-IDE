import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpContext } from '../.build/mcp/handlers.js';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

const noTools = {
  latex: { found: false, version: null, path: null },
  python: { found: false, version: null, path: null },
  manim: { found: false, version: null, path: null },
  ffmpeg: { found: false, version: null, path: null },
};

async function createClient(t, projectPath) {
  const server = new McpServer({ name: 'slideforge-test', version: '1.0.3' });
  const context = await createMcpContext(projectPath, server, {
    detectTools: async () => noTools,
    builderMode: 'mock',
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'slideforge-test-client', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  t.after(async () => {
    await client.close();
    await context.close();
  });
  return client;
}

test('registered MCP tools match the 19-tool contract', async (t) => {
  const fixture = path.join(repositoryRoot, 'fixtures/demo-lecture');
  const client = await createClient(t, fixture);
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name).sort();
  const contract = JSON.parse(await readFile(path.join(repositoryRoot, 'contract/mcp-tools.json'), 'utf8'));
  assert.deepEqual(names, [...contract.tools].sort());
  assert.equal(names.length, 19);
});

test('stdio MCP smoke lists tools and reports project health', async (t) => {
  const fixture = path.join(repositoryRoot, 'fixtures/demo-lecture');
  const cli = path.join(repositoryRoot, 'backend/.build/cli/main.js');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'mcp', fixture],
    env: { ...process.env, SLIDEFORGE_BUILDER: 'mock' },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'slideforge-stdio-smoke', version: '1.0.0' });
  await client.connect(transport);
  t.after(async () => client.close());
  const listed = await client.listTools();
  assert.equal(listed.tools.length, 19);
  const health = await client.callTool({ name: 'project_health', arguments: {} });
  assert.equal(health.isError, false);
  assert.equal(health.structuredContent?.projectName, 'Electromagnetic Induction');
});

test('MCP happy paths and low-to-high video verification flow', async (t) => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'slideforge-mcp-'));
  await cp(path.join(repositoryRoot, 'fixtures/demo-lecture'), fixture, { recursive: true });
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const client = await createClient(t, fixture);

  const health = await client.callTool({ name: 'project_health', arguments: {} });
  assert.equal(health.isError, false);
  assert.equal(health.structuredContent?.builderMode, 'mock');
  assert.match(health.structuredContent?.builderModeReason, /Mock builder mode was explicitly requested/);

  const slides = await client.callTool({ name: 'list_slides', arguments: {} });
  assert.equal(slides.isError, false);
  assert.ok(slides.structuredContent?.slides.length >= 6);

  const read = await client.callTool({
    name: 'read_file',
    arguments: { path: 'slides/001-title/slide.tex' },
  });

  test('MCP file tools reject project symlinks and concurrent writes stay atomic', async (t) => {
    const fixture = await mkdtemp(path.join(os.tmpdir(), 'slideforge-mcp-files-'));
    await cp(path.join(repositoryRoot, 'fixtures/demo-lecture'), fixture, { recursive: true });
    t.after(() => rm(fixture, { recursive: true, force: true }));
    const external = path.join(path.dirname(fixture), `${path.basename(fixture)}-outside.txt`);
    await writeFile(external, 'private');
    t.after(() => rm(external, { force: true }));
    try {
      await symlink(external, path.join(fixture, 'slides/001-title/private.txt'));
    } catch (error) {
      if (['EPERM', 'EACCES', 'ENOSYS', 'EINVAL'].includes(error?.code)) {
        t.skip(`The OS did not permit creating the symlink fixture (${error.code}).`);
        return;
      }
      throw error;
    }
    const client = await createClient(t, fixture);

    const read = await client.callTool({
      name: 'read_file',
      arguments: { path: 'slides/001-title/private.txt' },
    });
    assert.equal(read.isError, true);
    assert.equal(read.structuredContent?.error.code, 'INVALID_PATH');
    const write = await client.callTool({
      name: 'write_file',
      arguments: { path: 'slides/001-title/private.txt', content: 'overwrite' },
    });
    assert.equal(write.isError, true);
    assert.equal(write.structuredContent?.error.code, 'INVALID_PATH');
    assert.equal(await readFile(external, 'utf8'), 'private');

    const first = 'first complete source content\n'.repeat(100);
    const second = 'second complete source content\n'.repeat(100);
    const writes = await Promise.all([
      client.callTool({
        name: 'write_file',
        arguments: { path: 'slides/001-title/concurrent.txt', content: first },
      }),
      client.callTool({
        name: 'write_file',
        arguments: { path: 'slides/001-title/concurrent.txt', content: second },
      }),
    ]);
    assert.ok(writes.every((result) => result.isError === false));
    const finalContent = await readFile(
      path.join(fixture, 'slides/001-title/concurrent.txt'),
      'utf8',
    );
    assert.ok(finalContent === first || finalContent === second);
  });
  assert.equal(read.isError, false);
  assert.equal(typeof read.structuredContent?.content, 'string');
  const expectedHash = createHash('sha256')
    .update(read.structuredContent.content, 'utf8')
    .digest('hex');
  assert.equal(read.structuredContent?.hash, expectedHash);

  const write = await client.callTool({
    name: 'write_file',
    arguments: {
      path: 'slides/001-title/slide.tex',
      content: read.structuredContent.content,
      expectedHash: read.structuredContent.hash,
    },
  });
  assert.equal(write.isError, false);
  assert.equal(write.structuredContent?.hash, expectedHash);

  const before = await client.callTool({
    name: 'render_video',
    arguments: { slideId: '004-coil-demo', quality: 'high', waitSeconds: 0 },
  });
  assert.equal(before.isError, true);
  assert.equal(before.structuredContent?.error.code, 'not_verified');

  const low = await client.callTool({
    name: 'render_video',
    arguments: { slideId: '004-coil-demo', quality: 'low', waitSeconds: 60 },
  });
  assert.equal(low.isError, false);
  assert.equal(low.structuredContent?.job.status, 'succeeded');
  const buildMetadata = JSON.parse(await readFile(
    path.join(fixture, 'slides/004-coil-demo/build/meta.json'),
    'utf8',
  ));
  assert.match(buildMetadata.lowRenderSourceHash, /^[a-f0-9]{64}$/);

  const verify = await client.callTool({
    name: 'mark_video_verified',
    arguments: { slideId: '004-coil-demo', verified: true },
  });
  assert.equal(verify.isError, false);

  const high = await client.callTool({
    name: 'render_video',
    arguments: { slideId: '004-coil-demo', quality: 'high', waitSeconds: 60 },
  });
  assert.equal(high.isError, false);
  assert.equal(high.structuredContent?.job.status, 'succeeded');

  const denied = await client.callTool({
    name: 'read_file',
    arguments: { path: '../outside.txt' },
  });
  assert.equal(denied.isError, true);
  assert.equal(denied.structuredContent?.error.code, 'INVALID_PATH');

  const deleteDenied = await client.callTool({
    name: 'delete_slide',
    arguments: { slideId: '001-title', confirm: false },
  });
  assert.equal(deleteDenied.isError, true);
  assert.equal(deleteDenied.structuredContent?.error.code, 'INVALID_REQUEST');
});
