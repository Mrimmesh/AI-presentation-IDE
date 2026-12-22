import { basename, extname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
} from 'fastify';
import { NodeProjectStore } from '../core/node-project-store.mjs';
import { ProjectError } from '../core/errors.js';
import { BuildService } from '../core/build-service.js';
import { DiagnosticStore } from '../core/diagnostic-store.js';
import { JobQueue } from '../core/job-queue.js';
import { parseManifest, parseSlideMetadata } from '../core/manifest.js';
import type { ProjectStore } from '../core/project-store.js';
import { ProjectService } from '../core/project-service.js';
import { SlideService } from '../core/slide-service.js';
import type { JobQuality, SlidePatch, SlideType } from '../core/model.js';
import { normalizeProjectPath, validateSlideId } from '../core/path-safety.js';
import { EventHub, type EventName } from './event-hub.js';
import {
  detectToolchain,
  selectBuilderMode,
  type BuilderModeSelection,
  type ToolchainStatus,
} from './toolchain.js';

interface ProjectContext {
  rootPath: string;
  store: ProjectStore;
  project: ProjectService;
  slides: SlideService;
  builds: BuildService;
}

interface HttpErrorOptions {
  statusCode: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

class HttpError extends Error {
  constructor(readonly options: HttpErrorOptions) {
    super(options.message);
  }
}

export interface ServerOptions {
  projectPath?: string;
  builderMode?: string;
  detectTools?: () => Promise<ToolchainStatus>;
  events?: EventHub;
  logger?: boolean;
}

interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: FileNode[];
}

function requestError(message: string): never {
  throw new HttpError({ statusCode: 400, code: 'INVALID_REQUEST', message });
}

function recordBody(value: unknown, allowed: readonly string[], required: readonly string[]) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return requestError('Request body must be an object.');
  }
  const body = value as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => !allowed.includes(key)) ||
    required.some((key) => !(key in body))
  ) {
    return requestError('Request body has missing or unsupported fields.');
  }
  return body;
}

function errorResponse(reply: FastifyReply, statusCode: number, code: string, message: string, details = {}) {
  return reply.code(statusCode).send({ error: { code, message, details } });
}

function projectErrorStatus(error: ProjectError): number {
  switch (error.code) {
    case 'PROJECT_NOT_FOUND':
    case 'SLIDE_NOT_FOUND':
      return 404;
    case 'SLIDE_ALREADY_EXISTS':
    case 'VIDEO_NOT_VERIFIED':
      return 409;
    case 'NOT_RENDERED':
    case 'WRITE_FORBIDDEN':
    case 'BINARY_FILE':
      return error.code === 'NOT_RENDERED' ? 409 : 400;
    case 'stale_render':
    case 'not_verified':
      return 409;
    case 'CONFLICT':
      return 409;
    case 'JOB_NOT_FOUND':
      return 404;
    case 'BUILDER_NOT_IMPLEMENTED':
      return 501;
    case 'STORAGE_ERROR':
      return 500;
    default:
      return 400;
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function makeFileTree(context: ProjectContext, paths: string[]): FileNode {
  const root: FileNode = {
    name: basename(context.rootPath),
    path: '',
    type: 'directory',
    children: [],
  };
  const directories = new Map<string, FileNode>([['', root]]);

  for (const path of paths) {
    const parts = path.split('/');
    let parentPath = '';
    for (const [index, name] of parts.entries()) {
      const currentPath = parentPath ? `${parentPath}/${name}` : name;
      const isFile = index === parts.length - 1;
      if (isFile) {
        directories.get(parentPath)?.children?.push({
          name,
          path: currentPath,
          type: 'file',
        });
      } else {
        let directory = directories.get(currentPath);
        if (!directory) {
          directory = {
            name,
            path: currentPath,
            type: 'directory',
            children: [],
          };
          directories.get(parentPath)?.children?.push(directory);
          directories.set(currentPath, directory);
        }
        parentPath = currentPath;
      }
    }
  }

  const sort = (node: FileNode): void => {
    node.children?.sort((left, right) =>
      left.type === right.type
        ? left.name.localeCompare(right.name)
        : left.type === 'directory' ? -1 : 1,
    );
    for (const child of node.children ?? []) sort(child);
  };
  sort(root);
  return root;
}

function contentType(path: string): string {
  switch (extname(path).toLowerCase()) {
    case '.pdf': return 'application/pdf';
    case '.json': return 'application/json; charset=utf-8';
    case '.png': return 'image/png';
    case '.mp4': return 'video/mp4';
    default: return 'application/octet-stream';
  }
}

function parseByteRange(value: string, length: number): [number, number] | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || length === 0 || (!match[1] && !match[2])) return null;

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, length - suffixLength);
    end = length - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : length - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= length) return null;
    end = Math.min(end, length - 1);
  }

  return start <= end ? [start, end] : null;
}

function emit(events: EventHub, event: EventName, data: unknown): void {
  events.emit(event, data);
}

async function createContext(
  rootPath: string,
  queue: JobQueue,
  builderMode: 'real' | 'mock',
  events: EventHub,
  createIfMissing = false,
): Promise<ProjectContext> {
  const absolutePath = resolve(rootPath);
  const nodeStore = await NodeProjectStore.open(absolutePath, { createIfMissing });
  const store: ProjectStore = nodeStore;
  const project = new ProjectService(store);
  const slides = new SlideService(project, store);
  const diagnostics = new DiagnosticStore();
  const builds = new BuildService(
    project,
    store,
    queue,
    diagnostics,
    absolutePath,
    builderMode,
    (event, data) => emit(events, event, data),
  );
  return {
    rootPath: absolutePath,
    store,
    project,
    slides,
    builds,
  };
}

export async function createServer(options: ServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? true, bodyLimit: 2 * 1024 * 1024 });
  const events = options.events ?? new EventHub();
  const detect = options.detectTools ?? detectToolchain;
  let toolchainPromise: Promise<ToolchainStatus> | null = null;
  const getToolchain = (): Promise<ToolchainStatus> => {
    toolchainPromise ??= detect();
    return toolchainPromise;
  };
  const getBuilderSelection = async (): Promise<BuilderModeSelection> =>
    {
      try {
        return selectBuilderMode(options.builderMode ?? process.env.SLIDEFORGE_BUILDER ?? 'auto');
      } catch (error) {
        throw new HttpError({
          statusCode: 500,
          code: 'INVALID_CONFIGURATION',
          message: error instanceof Error ? error.message : 'Invalid builder configuration.',
        });
      }
    };
  const queue = new JobQueue((event, data) => emit(events, event, data));
  let context: ProjectContext | null = options.projectPath
    ? await createContext(options.projectPath, queue, (await getBuilderSelection()).mode, events)
    : null;
  app.addHook('onClose', async () => queue.close());

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof HttpError) {
      return errorResponse(
        reply,
        error.options.statusCode,
        error.options.code,
        error.options.message,
        error.options.details,
      );
    }
    if (error instanceof ProjectError) {
      return errorResponse(reply, projectErrorStatus(error), error.code, error.message, error.details);
    }
    if (isNodeError(error) && error.code === 'ENOENT') {
      return errorResponse(reply, 404, 'FILE_NOT_FOUND', 'The requested project file was not found.');
    }
    const validation = (error as FastifyError).validation;
    if (validation) {
      return errorResponse(reply, 400, 'INVALID_REQUEST', 'Request did not match the expected shape.');
    }
    if (
      'statusCode' in error &&
      typeof error.statusCode === 'number' &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      const code = error.statusCode === 413 ? 'REQUEST_TOO_LARGE' : 'INVALID_REQUEST';
      const message = error.statusCode === 413
        ? 'Request body exceeds the configured size limit.'
        : 'Request is malformed or invalid.';
      return errorResponse(reply, error.statusCode, code, message);
    }
    request.log.error(error);
    return errorResponse(reply, 500, 'INTERNAL_ERROR', 'The request could not be completed.');
  });

  app.setNotFoundHandler((_request, reply) =>
    errorResponse(reply, 404, 'NOT_FOUND', 'The requested API route was not found.'),
  );

  function requireProject(): ProjectContext {
    if (!context) {
      throw new HttpError({
        statusCode: 409,
        code: 'PROJECT_NOT_OPEN',
        message: 'No project is currently open.',
      });
    }
    return context;
  }

  async function activateProject(path: string, createIfMissing: boolean): Promise<ProjectContext> {
    const opened = await createContext(path, queue, (await getBuilderSelection()).mode, events, createIfMissing);
    const snapshot = await opened.builds.projectSnapshot();
    context = opened;
    emit(events, 'project.reloaded', { project: snapshot });
    return opened;
  }

  app.get('/api/health', async (_request, reply) => {
    const tools = await getToolchain();
    const selection = await getBuilderSelection();
    return reply.send({
      builderMode: selection.mode,
      builderModeReason: selection.reason,
      tools,
    });
  });

  app.get('/api/project', async (_request, reply) =>
    reply.send(await requireProject().builds.projectSnapshot()),
  );

  app.post('/api/project/open', async (request, reply) => {
    const body = recordBody(request.body, ['path'], ['path']);
    if (typeof body.path !== 'string' || body.path.trim() === '') requestError('Project path must be a non-empty string.');
    const opened = await activateProject(body.path, false);
    return reply.send(await opened.builds.projectSnapshot());
  });

  app.post('/api/project/create', async (request, reply) => {
    const body = recordBody(request.body, ['path', 'title'], ['path', 'title']);
    if (
      typeof body.path !== 'string' || body.path.trim() === '' ||
      typeof body.title !== 'string' || body.title.trim() === ''
    ) {
      requestError('Project path and title must be non-empty strings.');
    }
    const opened = await createContext(body.path, queue, (await getBuilderSelection()).mode, events, true);
    await opened.project.create(body.title);
    context = opened;
    const snapshot = await opened.builds.projectSnapshot();
    emit(events, 'project.reloaded', { project: snapshot });
    return reply.code(201).send(snapshot);
  });

  app.get('/api/files/tree', async (_request, reply) => {
    const opened = requireProject();
    return reply.send({ tree: makeFileTree(opened, await opened.store.listFiles()) });
  });

  app.get<{ Querystring: { path?: string } }>('/api/files', async (request, reply) => {
    const opened = requireProject();
    if (typeof request.query.path !== 'string' || request.query.path.length === 0) {
      requestError('A project-relative path query parameter is required.');
    }
    const path = normalizeProjectPath(request.query.path);
    return reply.send({ path, content: await opened.store.readText(path) });
  });

  app.put('/api/files', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['path', 'content', 'expectedHash'], ['path', 'content']);
    if (typeof body.path !== 'string' || typeof body.content !== 'string') {
      requestError('File path and content must be strings.');
    }
    if (body.expectedHash !== undefined && typeof body.expectedHash !== 'string') {
      requestError('expectedHash must be a string.');
    }
    const path = normalizeProjectPath(body.path);
    if (
      path === 'build' || path.startsWith('build/') ||
      path === '.slideforge' || path.startsWith('.slideforge/') ||
      path === '.git' || path.startsWith('.git/') ||
      path === 'node_modules' || path.startsWith('node_modules/')
    ) {
      throw new ProjectError('WRITE_FORBIDDEN', 'Generated build and cache files cannot be written through the file API.');
    }
    if (
      await opened.store.exists(path)
    ) {
      const currentHash = createHash('sha256').update(await opened.store.readText(path), 'utf8').digest('hex');
      if (typeof body.expectedHash === 'string' && body.expectedHash !== currentHash) {
        throw new ProjectError(
          'CONFLICT',
          'The file changed since it was read.',
          { details: { path, currentHash } },
        );
      }
    } else if (typeof body.expectedHash === 'string') {
      throw new ProjectError(
        'CONFLICT',
        'The file changed since it was read.',
        { details: { path, currentHash: null } },
      );
    }
    if (path === 'slideforge.json') {
      const manifest = parseManifest(body.content);
      for (const id of manifest.slides) await opened.project.readSlide(id);
      await opened.project.saveManifest(manifest);
    } else if (/^slides\/[^/]+\/slide\.json$/.test(path)) {
      const id = validateSlideId(path.split('/')[1] ?? '');
      const metadata = parseSlideMetadata(body.content, id);
      const sourceFiles = metadata.type === 'text'
        ? [metadata.source, metadata.override].filter((source) => source !== null)
        : [metadata.scene];
      for (const source of sourceFiles) {
        if (!(await opened.store.exists(`slides/${id}/${source}`))) {
          throw new ProjectError('INVALID_SLIDE', `Slide ${id} source file is missing: ${source}`);
        }
      }
      await opened.store.writeTextAtomic(path, JSON.stringify(metadata, null, 2));
    } else {
      await opened.store.writeTextAtomic(path, body.content);
    }
    const slideFileMatch = /^slides\/([^/]+)\/(.+)$/.exec(path);
    if (slideFileMatch) {
      const slide = await opened.project.readSlide(slideFileMatch[1] ?? '');
      if (
        slide.type === 'video' &&
        (slideFileMatch[2] === 'slide.json' || slideFileMatch[2] === slide.scene)
      ) {
        await opened.slides.resetVerification(slide.id);
      }
    }
    await opened.builds.refreshStatuses();
    if (path === 'slideforge.json' || /^slides\/[^/]+\/slide\.json$/.test(path)) {
      emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    }
    emit(events, 'file.changed', { path, origin: 'app' });
    return reply.send({ path, written: true });
  });

  app.post('/api/slides', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['type', 'title', 'afterId'], ['type', 'title']);
    if (
      (body.type !== 'text' && body.type !== 'video') ||
      typeof body.title !== 'string' ||
      (body.afterId !== undefined && body.afterId !== null && typeof body.afterId !== 'string')
    ) {
      requestError('Slide type, title, or insertion point is invalid.');
    }
    const slide = await opened.slides.create(body.type as SlideType, body.title, body.afterId ?? undefined);
    emit(events, 'slide.status', { slideId: slide.id, status: slide.status });
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(201).send(slide);
  });

  app.post<{ Params: { id: string } }>('/api/slides/:id/duplicate', async (request, reply) => {
    const opened = requireProject();
    const slide = await opened.slides.duplicate(request.params.id);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(201).send(slide);
  });

  app.patch<{ Params: { id: string } }>('/api/slides/:id', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(
      request.body,
      ['title', 'notes', 'depth', 'caption', 'sceneClass'],
      [],
    );
    if (Object.keys(body).length === 0) requestError('Slide patch must include at least one field.');
    const slide = await opened.slides.patch(request.params.id, body as SlidePatch);
    await opened.builds.refreshStatuses();
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.send(slide);
  });

  app.delete<{ Params: { id: string } }>('/api/slides/:id', async (request, reply) => {
    const opened = requireProject();
    await queue.cancelSlideJobs(request.params.id, opened.rootPath);
    await opened.slides.delete(request.params.id);
    opened.builds.removeSlide(request.params.id);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(204).send();
  });

  app.put('/api/slides/order', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['ids'], ['ids']);
    if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== 'string')) {
      requestError('Slide order must be an array of slide ids.');
    }
    const ids = body.ids as string[];
    await opened.slides.reorder(ids);
    const project = await opened.builds.projectSnapshot();
    emit(events, 'project.reloaded', { project });
    return reply.send({ slides: project.slides });
  });

  app.get('/api/diagnostics', async (request, reply) => {
    const opened = requireProject();
    const slideId = (request.query as { slideId?: string }).slideId;
    if (slideId !== undefined) await opened.project.readSlide(validateSlideId(slideId));
    return reply.send({ diagnostics: opened.builds.diagnosticsFor(slideId) });
  });

  app.post('/api/builds', async (request, reply) => {
    const body = recordBody(request.body, ['scope', 'slideId', 'force'], ['scope']);
    const force = body.force ?? false;
    if (typeof force !== 'boolean') requestError('Build force must be a boolean.');

    let job;
    if (body.scope === 'slide') {
      if (typeof body.slideId !== 'string') requestError('A slide id is required for a slide build.');
      job = await requireProject().builds.buildSlide(validateSlideId(body.slideId), force);
    } else if (body.scope === 'all') {
      if (body.slideId !== undefined && body.slideId !== null) {
        requestError('slideId must be null or omitted when building all slides.');
      }
      job = await requireProject().builds.buildAll(force);
    } else {
      requestError('Build scope must be slide or all.');
    }
    return reply.code(202).send(job);
  });

  app.post<{ Params: { id: string } }>('/api/videos/:id/render', async (request, reply) => {
    const body = recordBody(request.body, ['quality'], ['quality']);
    if (body.quality !== 'low' && body.quality !== 'high') {
      requestError('Video quality must be low or high.');
    }
    const job = await requireProject().builds.renderVideo(
      validateSlideId(request.params.id),
      body.quality as JobQuality,
    );
    return reply.code(202).send(job);
  });

  app.post<{ Params: { id: string } }>('/api/videos/:id/verify', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['verified'], ['verified']);
    if (typeof body.verified !== 'boolean') {
      requestError('verified must be a boolean.');
    }
    const slide = await opened.slides.markVideoVerified(
      validateSlideId(request.params.id),
      body.verified,
    );
    await opened.builds.refreshStatuses();
    emit(events, 'slide.status', { slideId: slide.id, status: slide.status });
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.send(await opened.builds.projectSnapshot().then((snapshot) =>
      snapshot.slides.find((entry) => entry.id === slide.id) ?? slide,
    ));
  });

  app.get('/api/jobs', async (_request, reply) =>
    reply.send({ jobs: queue.list() }),
  );

  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (request, reply) => {
    const job = queue.get(request.params.id);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', `Job ${request.params.id} does not exist.`);
    return reply.send(job);
  });

  app.post<{ Params: { id: string } }>('/api/jobs/:id/cancel', async (request, reply) => {
    const job = queue.cancel(request.params.id);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', `Job ${request.params.id} does not exist.`);
    return reply.send(job);
  });

  app.get<{ Params: { slideId: string; '*': string } }>(
    '/artifacts/:slideId/build/*',
    async (request, reply) => {
      const opened = requireProject();
      const slideId = validateSlideId(request.params.slideId);
      await opened.project.readSlide(slideId);
      const filePath = normalizeProjectPath(request.params['*']);
      const path = `slides/${slideId}/build/${filePath}`;
      const data = Buffer.from(await opened.store.readBinary(path));
      const type = contentType(filePath);
      const isVideo = type === 'video/mp4';
      const range = request.headers.range;
      if (isVideo) reply.header('Accept-Ranges', 'bytes');

      if (isVideo && range !== undefined) {
        const bounds = parseByteRange(range, data.length);
        if (!bounds) {
          return reply.code(416).header('Content-Range', `bytes */${data.length}`).send();
        }
        const [start, end] = bounds;
        const body = data.subarray(start, end + 1);
        return reply
          .code(206)
          .type(type)
          .header('Content-Range', `bytes ${start}-${end}/${data.length}`)
          .header('Content-Length', body.length)
          .send(body);
      }

      return reply.type(type).header('Content-Length', data.length).send(data);
    },
  );

  const pendingFeatures = [
    '/api/export/pdf',
    '/api/export/latest.pdf',
  ];
  for (const path of pendingFeatures) {
    app.all(path, async (_request, reply) =>
      errorResponse(reply, 501, 'FEATURE_NOT_IMPLEMENTED', 'This operation is planned for a later backend milestone.'),
    );
  }

  app.get('/api/events', async (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(': connected\n\n');

    const unsubscribe = events.subscribe((message) => {
      if (!reply.raw.destroyed && reply.raw.writable) {
        reply.raw.write(`event: ${message.event}\ndata: ${JSON.stringify(message.data)}\n\n`);
      }
    });
    const heartbeat = setInterval(() => {
      if (!reply.raw.destroyed && reply.raw.writable) reply.raw.write(': keep-alive\n\n');
    }, 15_000);
    heartbeat.unref();
    let disconnected = false;
    const cleanup = (): void => {
      if (disconnected) return;
      disconnected = true;
      clearInterval(heartbeat);
      unsubscribe();
    };
    reply.raw.on('close', cleanup);
    reply.raw.socket?.on('close', cleanup);
    request.raw.on('aborted', cleanup);
    request.raw.on('close', cleanup);
  });

  return app;
}
