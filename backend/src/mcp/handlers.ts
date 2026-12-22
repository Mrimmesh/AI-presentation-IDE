import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { NodeProjectStore } from '../core/node-project-store.mjs';
import { ProjectError } from '../core/errors.js';
import { ProjectService } from '../core/project-service.js';
import { SlideService } from '../core/slide-service.js';
import { BuildService } from '../core/build-service.js';
import { DiagnosticStore } from '../core/diagnostic-store.js';
import { JobQueue } from '../core/job-queue.js';
import type { Job } from '../core/model.js';
import { EventHub } from '../server/event-hub.js';
import { detectToolchain, selectBuilderMode, type ToolchainStatus } from '../server/toolchain.js';
import { normalizeProjectPath, validateSlideId } from '../core/path-safety.js';
import type { ProjectStore } from '../core/project-store.js';
import type { SlidePatch } from '../core/model.js';
import * as schemas from './schemas.js';

export interface McpContext {
  server: McpServer;
  queue: JobQueue;
  close(): Promise<void>;
}

interface ToolContext {
  rootPath: string;
  rootRealPath: string;
  store: ProjectStore;
  project: ProjectService;
  slides: SlideService;
  builds: BuildService;
  queue: JobQueue;
  toolchain: ToolchainStatus;
  builderMode: 'real' | 'mock';
  builderModeReason: string;
}

function textResult(structuredContent: unknown, summary: string, isError = false): CallToolResult {
  return {
    structuredContent: structuredContent as Record<string, unknown>,
    isError,
    content: [{ type: 'text' as const, text: summary }],
  };
}

function errorCode(error: unknown): string {
  if (error instanceof ProjectError) return error.code;
  if (error instanceof Error) {
    if (error.name === 'SyntaxError') return 'INVALID_REQUEST';
    return 'INTERNAL_ERROR';
  }
  return 'INTERNAL_ERROR';
}

function safeError(error: unknown): string {
  if (error instanceof ProjectError) return error.message;
  if (error instanceof Error) return error.message.replace(/[/\\][^\n]*?/g, '<project>');
  return 'The operation could not be completed.';
}

function reservedPath(path: string): boolean {
  const parts = path.split('/');
  return parts.some((part) =>
    part === '.git' || part === 'node_modules' || part === '.slideforge' ||
    part === 'build',
  );
}

async function waitForJob(queue: JobQueue, job: Job, waitSeconds: number): Promise<Job> {
  if (waitSeconds <= 0) return queue.get(job.id) ?? job;
  const deadline = Date.now() + waitSeconds * 1_000;
  while (Date.now() < deadline) {
    const current = queue.get(job.id);
    if (current && ['succeeded', 'failed', 'cancelled'].includes(current.status)) return current;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
  }
  return queue.get(job.id) ?? job;
}

export async function createMcpContext(
  projectPath: string,
  server: McpServer,
  options: { detectTools?: () => Promise<ToolchainStatus>; builderMode?: 'real' | 'mock' } = {},
): Promise<McpContext> {
  const absolute = resolve(projectPath);
  const store = await NodeProjectStore.open(absolute) as unknown as ProjectStore;
  const rootRealPath = absolute;
  const project = new ProjectService(store);
  const slides = new SlideService(project, store);
  const queue = new JobQueue(() => undefined);
  const diagnostics = new DiagnosticStore();
  const toolchain = await (options.detectTools ?? detectToolchain)();
  const selection = options.builderMode
    ? selectBuilderMode(options.builderMode)
    : selectBuilderMode(process.env.SLIDEFORGE_BUILDER);
  const builderMode = selection.mode;
  const events = new EventHub();
  const builds = new BuildService(
    project,
    store,
    queue,
    diagnostics,
    rootRealPath,
    builderMode,
    (event, data) => events.emit(event as never, data),
  );
  await project.readManifest();
  const context: ToolContext = {
    rootPath: absolute,
    rootRealPath,
    store,
    project,
    slides,
    builds,
    queue,
    toolchain,
    builderMode,
    builderModeReason: selection.reason,
  };

  const register = <Args extends z.ZodObject<z.ZodRawShape>>(
    name: string,
    description: string,
    inputSchema: Args,
    handler: (args: z.infer<Args>) => Promise<unknown>,
  ) => {
    server.tool(name, description, inputSchema.shape, async (args: Record<string, unknown>) => {
      try {
        const value = await handler(inputSchema.parse(args) as z.infer<Args>);
        const summary = typeof value === 'object' && value !== null && 'summary' in value
          ? String((value as { summary?: unknown }).summary ?? `${name} completed.`)
          : `${name} completed.`;
        const structured = typeof value === 'object' && value !== null && 'summary' in value
          ? structuredWithoutSummary(value)
          : value;
        return textResult(structured as Record<string, unknown>, summary);
      } catch (error) {
        const code = errorCode(error);
        const message = safeError(error);
        return textResult({ error: { code, message, details: error instanceof ProjectError ? error.details ?? {} : {} } }, `${code}: ${message}`, true);
      }
    });
  };

  const structuredWithoutSummary = (value: unknown): unknown => {
    const copy = { ...(value as Record<string, unknown>) };
    delete copy.summary;
    return copy;
  };

  register('project_health', 'Return project and toolchain health for the fixed MCP project root. Use before editing or building to verify the project, slide count, builder mode, toolchain versions and server version. It never returns absolute paths. Common errors: PROJECT_NOT_FOUND or INVALID_PROJECT.', schemas.emptySchema, async () => {
    const snapshot = await context.builds.projectSnapshot();
    const sanitizedTools = Object.fromEntries(Object.entries(context.toolchain).map(([key, tool]) => [
      key,
      { found: tool.found, version: tool.version },
    ]));
    return {
      projectName: snapshot.manifest.title,
      slideCount: snapshot.slides.length,
      builderMode: context.builderMode,
      builderModeReason: context.builderModeReason,
      toolchain: sanitizedTools,
      serverVersion: '1.0.3',
      summary: `Project ${snapshot.manifest.title} has ${snapshot.slides.length} slides.`,
    };
  });

  register('list_slides', 'List all slides in presentation order. Use to choose a slide id or inspect current status and verification state. Common errors: PROJECT_NOT_FOUND or INVALID_PROJECT.', schemas.emptySchema, async () => {
    const snapshot = await context.builds.projectSnapshot();
    return { slides: snapshot.slides, summary: `Listed ${snapshot.slides.length} slides.` };
  });

  register('get_slide', 'Read one slide summary and metadata. Use before patching or building a specific slide. Returns slide metadata and status. Errors: SLIDE_NOT_FOUND or INVALID_SLIDE.', schemas.slideIdSchema, async ({ slideId }) => {
    const id = validateSlideId(slideId);
    const [metadata, snapshot] = await Promise.all([
      context.project.readSlide(id),
      context.builds.projectSnapshot(),
    ]);
    return {
      slide: metadata,
      status: snapshot.slides.find((entry) => entry.id === id) ?? null,
      summary: `Read slide ${id}.`,
    };
  });

  register('list_files', 'List the project source tree without .git, node_modules, .slideforge or generated build directories. Use depth and limit to cap traversal. Returns relative paths, sizes and types. Errors: INVALID_PATH or STORAGE_ERROR.', schemas.listFilesSchema, async ({ depth = 6, limit = 2_000 }) => {
    const entries: Array<{ name: string; path: string; type: 'file' | 'directory'; size: number }> = [];
    const paths = await context.store.listFiles();
    const directories = new Set<string>();
    for (const filePath of paths) {
      if (reservedPath(filePath)) continue;
      const segments = filePath.split('/');
      if (segments.length > depth) continue;
      for (let index = 1; index < segments.length; index += 1) {
        directories.add(segments.slice(0, index).join('/'));
      }
      if (entries.length >= limit) break;
      const content = await context.store.readBinary(filePath);
      entries.push({
        name: segments.at(-1) ?? filePath,
        path: filePath,
        type: 'file',
        size: content.byteLength,
      });
    }
    for (const directory of [...directories].sort()) {
      if (directory.split('/').length > depth) continue;
      if (entries.length >= limit) break;
      entries.push({
        name: directory.split('/').at(-1) ?? directory,
        path: directory,
        type: 'directory',
        size: 0,
      });
    }
    entries.sort((left, right) => left.path.localeCompare(right.path));
    return { entries, truncated: entries.length >= limit, summary: `Listed ${entries.length} project entries.` };
  });

  register('read_file', 'Read a UTF-8 project text file up to 1 MB. Use for source inspection before editing. Refuses binary files and generated, VCS or dependency directories. Errors: INVALID_PATH, BINARY_FILE or FILE_TOO_LARGE.', schemas.fileReadSchema, async ({ path }) => {
    const safe = normalizeProjectPath(path);
    if (reservedPath(safe)) throw new ProjectError('INVALID_PATH', 'This project area is not accessible through file tools.');
    if (safe.includes('\0')) throw new ProjectError('INVALID_PATH', 'Path contains invalid characters.');
    const buffer = Buffer.from(await context.store.readBinary(safe));
    if (buffer.length > 1024 * 1024) throw new ProjectError('STORAGE_ERROR', 'File exceeds the 1 MB read limit.');
    if (buffer.includes(0)) throw new ProjectError('BINARY_FILE', 'Binary files cannot be read as UTF-8 text.');
    const content = buffer.toString('utf8');
    if (content.includes('\uFFFD')) throw new ProjectError('BINARY_FILE', 'The file is not valid UTF-8 text.');
    return {
      path: safe,
      content,
      hash: createHash('sha256').update(buffer).digest('hex'),
      summary: `Read ${safe}.`,
    };
  });

  register('write_file', 'Atomically write UTF-8 content to a project source file. Pass expectedHash from read_file or a prior write to prevent stale overwrites. Refuses build/, .slideforge/, .git/, and node_modules/. Returns the new hash or CONFLICT with the current hash. Errors: CONFLICT, INVALID_PATH or WRITE_FORBIDDEN.', schemas.fileWriteSchema, async ({ path, content, expectedHash }) => {
    const safe = normalizeProjectPath(path);
    if (reservedPath(safe)) throw new ProjectError('WRITE_FORBIDDEN', 'This project area cannot be written through file tools.');
    const exists = await context.store.exists(safe);
    if (exists) {
      const current = await context.store.readText(safe);
      const currentHash = createHash('sha256').update(current, 'utf8').digest('hex');
      if (expectedHash && expectedHash !== currentHash) {
        throw new ProjectError('CONFLICT', 'The file changed since it was read.', { details: { currentHash, path: safe } });
      }
    } else if (expectedHash) {
      throw new ProjectError('CONFLICT', 'The file changed since it was read.', { details: { currentHash: null, path: safe } });
    }
    await context.store.writeTextAtomic(safe, content);
    const slideFileMatch = /^slides\/([^/]+)\/(.+)$/.exec(safe);
    if (slideFileMatch) {
      const slide = await context.project.readSlide(slideFileMatch[1] ?? '');
      if (
        slide.type === 'video' &&
        (slideFileMatch[2] === 'slide.json' || slideFileMatch[2] === slide.scene)
      ) {
        await context.slides.resetVerification(slide.id);
      }
    }
    const hash = createHash('sha256').update(content, 'utf8').digest('hex');
    return { path: safe, written: true, hash, summary: `Wrote ${safe}.` };
  });

  register('create_slide', 'Create a text or video slide and insert it after an optional slide id. Use when adding a new presentation slide. Returns the new slide summary. Errors: INVALID_SLIDE or SLIDE_ALREADY_EXISTS.', schemas.slideCreateSchema, async (args) => {
    const slide = await context.slides.create(args.type, args.title, args.afterId);
    return { slide, summary: `Created slide ${slide.id}.` };
  });

  register('update_slide', 'Patch editable slide fields: title, notes, depth, caption and sceneClass. Use after reading the slide; sceneClass changes automatically reset video verification. Returns the updated summary. Errors: INVALID_SLIDE or SLIDE_NOT_FOUND.', schemas.slideUpdateSchema, async ({ slideId, ...patch }) => {
    const clean = patch as SlidePatch;
    const slide = await context.slides.patch(validateSlideId(slideId), clean);
    return { slide, summary: `Updated slide ${slide.id}.` };
  });

  register('duplicate_slide', 'Duplicate a slide and reset verification for duplicated video slides. Use to copy an existing slide. Errors: SLIDE_NOT_FOUND or SLIDE_ALREADY_EXISTS.', schemas.slideIdSchema, async ({ slideId }) => {
    const slide = await context.slides.duplicate(validateSlideId(slideId));
    return { slide, summary: `Duplicated slide as ${slide.id}.` };
  });

  register('reorder_slides', 'Replace slide order with an exact list of every existing slide id. Use to reorder without dragging. Errors: INVALID_ORDER.', schemas.reorderSchema, async ({ ids }) => {
    const slides = await context.slides.reorder(ids);
    return { ids: slides, summary: `Reordered ${slides.length} slides.` };
  });

  register('delete_slide', 'Delete a slide only when confirm is true. Use for explicit destructive removal. Returns deleted=true. Errors: INVALID_REQUEST or SLIDE_NOT_FOUND.', schemas.deleteSchema, async ({ slideId, confirm }) => {
    if (!confirm) throw new ProjectError('INVALID_REQUEST', 'Set confirm to true to delete the slide.');
    await context.queue.cancelSlideJobs(validateSlideId(slideId), context.rootRealPath);
    await context.slides.delete(slideId);
    context.builds.removeSlide(slideId);
    return { deleted: true, slideId, summary: `Deleted slide ${slideId}.` };
  });

  register('mark_video_verified', 'Mark a video slide verified only when a low-quality render was built from the current named scene file and class. Use only after human or agent review. Returns the slide summary. Errors: INVALID_SLIDE, NOT_RENDERED or stale_render.', schemas.markVerifiedSchema, async ({ slideId, verified }) => {
    const slide = await context.slides.markVideoVerified(validateSlideId(slideId), verified);
    await context.builds.refreshStatuses();
    return { slide, summary: `Video slide ${slide.id} verified=${verified}.` };
  });

  register('build_slide', 'Build one slide using mock or real mode. Returns a job immediately; waitSeconds 0-60 optionally waits for completion. Use after source edits. Errors: SLIDE_NOT_FOUND or INVALID_SLIDE.', schemas.buildSlideSchema, async ({ slideId, force = false, waitSeconds = 0 }) => {
    const job = await context.builds.buildSlide(validateSlideId(slideId), force);
    const final = await waitForJob(context.queue, job, waitSeconds);
    return { job: final, summary: `Build job ${final.id} is ${final.status}.` };
  });

  register('build_all', 'Build every slide using mock or real mode. Returns a job immediately; waitSeconds 0-60 optionally waits for completion. Errors: STORAGE_ERROR or BUILDER_NOT_IMPLEMENTED.', schemas.buildAllSchema, async ({ force = false, waitSeconds = 0 }) => {
    const job = await context.builds.buildAll(force);
    const final = await waitForJob(context.queue, job, waitSeconds);
    return { job: final, summary: `Build-all job ${final.id} is ${final.status}.` };
  });

  register('render_video', 'Render low or high quality for a video slide. High quality is rejected until current source verification. Returns a job immediately; waitSeconds 0-60 optionally waits. Errors: not_verified, INVALID_SLIDE or NOT_RENDERED.', schemas.renderVideoSchema, async ({ slideId, quality, waitSeconds = 0 }) => {
    const job = await context.builds.renderVideo(validateSlideId(slideId), quality);
    const final = await waitForJob(context.queue, job, waitSeconds);
    return { job: final, summary: `Video render job ${final.id} is ${final.status}.` };
  });

  register('get_diagnostics', 'Get project or slide diagnostics with file, line, column and message for exact source navigation. Use after a failed build. Errors: SLIDE_NOT_FOUND or INVALID_SLIDE.', schemas.diagnosticsSchema, async ({ slideId }) => {
    const id = slideId ? validateSlideId(slideId) : undefined;
    if (id) await context.project.readSlide(id);
    const diagnostics = context.builds.diagnosticsFor(id);
    return { diagnostics, summary: `Found ${diagnostics.length} diagnostics.` };
  });

  register('get_job', 'Get job status, progress and the last 50 log lines. Use to inspect or finish a build started without waiting. Errors: JOB_NOT_FOUND.', schemas.jobIdSchema, async ({ jobId }) => {
    const job = context.queue.get(jobId);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', 'The requested job does not exist.');
    return { job, logs: context.queue.logsFor(jobId, 50), summary: `Job ${jobId} is ${job.status}.` };
  });

  register('list_jobs', 'List all jobs, newest first, with status and progress. Use to find recent builds or renders. No required inputs.', schemas.emptySchema, async () => {
    const jobs = context.queue.list();
    return { jobs, summary: `Listed ${jobs.length} jobs.` };
  });

  register('cancel_job', 'Cancel a queued or running job. Use to stop unwanted work. Returns the cancellation state. Errors: JOB_NOT_FOUND.', schemas.jobIdSchema, async ({ jobId }) => {
    const job = context.queue.cancel(jobId);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', 'The requested job does not exist.');
    return { job, summary: `Job ${jobId} is ${job.status}.` };
  });

  return {
    server,
    queue,
    close: async () => {
      await context.queue.close();
      await server.close();
    },
  };
}
