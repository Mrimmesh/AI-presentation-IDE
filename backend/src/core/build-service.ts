import { hashInputs } from './hash-service.js';
import { ProjectError } from './errors.js';
import type { DiagnosticStore } from './diagnostic-store.js';
import { createDiagnostic } from './diagnostic-store.js';
import type { JobExecutionContext, JobQueue } from './job-queue.js';
import type {
  Job,
  JobQuality,
  ProjectSnapshot,
  SlideMetadata,
  SlideStatus,
} from './model.js';
import { ProjectService } from './project-service.js';
import type { ProjectStore } from './project-store.js';
import { MockBuilder } from '../builders/mock-builder.js';
import { videoSceneSourceHash } from './video-verification.js';

type BuildEventName = 'slide.status' | 'diagnostics.updated';
type EventPublisher = (event: BuildEventName, data: unknown) => void;
type BuilderMode = 'real' | 'mock';

interface StoredBuildMetadata {
  inputHash: string;
  builderMode: 'real' | 'mock';
  builtAt: string;
  pageCount: number | null;
  quality?: JobQuality;
  sceneSourceHash?: string;
  lowRenderSourceHash?: string;
}

interface SlideBuildStatus {
  status: SlideStatus;
  pageCount: number | null;
}

export class BuildService {
  private readonly mockBuilder: MockBuilder;
  private readonly statusOverrides = new Map<string, 'building' | 'failed'>();
  private readonly failedInputHashes = new Map<string, string | null>();
  private readonly observedStatuses = new Map<string, SlideStatus>();

  constructor(
    private readonly project: ProjectService,
    private readonly store: ProjectStore,
    private readonly queue: JobQueue,
    private readonly diagnostics: DiagnosticStore,
    private readonly scopeId: string,
    private readonly builderMode: BuilderMode,
    private readonly publish: EventPublisher,
  ) {
    this.mockBuilder = new MockBuilder(store);
    this.diagnostics.replaceProject(builderMode === 'mock'
      ? [createDiagnostic(
        'info',
        'toolchain',
        'Mock builder is active. Generated outputs are placeholders, not real renders.',
      )]
      : []);
  }

  async buildSlide(slideId: string, force = false): Promise<Job> {
    const slide = await this.project.readSlide(slideId);
    return this.enqueueSlide(slide, force);
  }

  async buildAll(force = false): Promise<Job> {
    const manifest = await this.project.readManifest();
    const slides = await Promise.all(manifest.slides.map((id) => this.project.readSlide(id)));
    return this.queue.enqueue({
      kind: 'build-all',
      slideId: null,
      quality: null,
      lane: 'exclusive',
      scopeId: this.scopeId,
      run: async (context) => {
        for (const [index, slide] of slides.entries()) {
          if (context.signal.aborted) throw cancellationError();
          const progressContext = this.progressContext(context, index, slides.length);
          await this.buildOne(slide, force, progressContext, 'low');
        }
      },
    });
  }

  async renderVideo(slideId: string, quality: JobQuality): Promise<Job> {
    const slide = await this.project.readSlide(slideId);
    if (slide.type !== 'video') {
      throw new ProjectError('INVALID_SLIDE', 'Only video slides can be rendered.');
    }
    if (quality === 'high') await this.requireVerifiedVideo(slide.id);
    return this.queue.enqueue({
      kind: 'render-video',
      slideId,
      quality,
      lane: 'manim',
      scopeId: this.scopeId,
      run: async (context) => {
        const currentSlide = await this.project.readSlide(slide.id);
        if (quality === 'high') await this.requireVerifiedVideo(slide.id);
        if (currentSlide.type !== 'video') {
          throw new ProjectError('INVALID_SLIDE', 'Only video slides can be rendered.');
        }
        await this.buildOne(currentSlide, false, context, quality);
      },
    });
  }

  async projectSnapshot(): Promise<ProjectSnapshot> {
    const snapshot = await this.project.open();
    const slides = await Promise.all(snapshot.slides.map(async (summary) => {
      const current = await this.buildStatus(summary.id);
      const previous = this.observedStatuses.get(summary.id);
      if (previous !== undefined && previous !== current.status) {
        this.publish('slide.status', { slideId: summary.id, status: current.status });
      }
      this.observedStatuses.set(summary.id, current.status);
      return { ...summary, ...current };
    }));
    return { manifest: snapshot.manifest, slides };
  }

  async refreshStatuses(): Promise<void> {
    await this.projectSnapshot();
  }

  removeSlide(slideId: string): void {
    this.statusOverrides.delete(slideId);
    this.failedInputHashes.delete(slideId);
    this.observedStatuses.delete(slideId);
    this.diagnostics.clearSlide(slideId);
  }

  diagnosticsFor(slideId?: string) {
    return this.diagnostics.list(slideId);
  }

  private async enqueueSlide(slide: SlideMetadata, force: boolean): Promise<Job> {
    const video = slide.type === 'video';
    return this.queue.enqueue({
      kind: 'build-slide',
      slideId: slide.id,
      quality: video ? 'low' : null,
      lane: video ? 'manim' : 'latex',
      scopeId: this.scopeId,
      run: (context) => this.buildOne(slide, force, context, 'low'),
    });
  }

  private async buildOne(
    slide: SlideMetadata,
    force: boolean,
    context: JobExecutionContext,
    quality: JobQuality,
  ): Promise<void> {
    const slideId = slide.id;
    this.setStatus(slideId, 'building');
    this.failedInputHashes.delete(slideId);
    this.diagnostics.replaceSlide(slideId, []);
    this.publish('diagnostics.updated', {
      slideId,
      diagnostics: this.diagnostics.list(slideId),
    });

    let inputHash: string | null = null;
    try {
      const sceneSourceHash = slide.type === 'video'
        ? await videoSceneSourceHash(slide, this.store)
        : undefined;
      inputHash = await this.inputHash(slide);
      if (!force && await this.canUseCache(slide, inputHash, quality)) {
        context.log('stdout', `Build cache hit for ${slideId}.`);
        this.statusOverrides.delete(slideId);
        context.setProgress(1);
        this.observedStatuses.set(slideId, 'ready');
        this.publish('slide.status', { slideId, status: 'ready' });
        return;
      }

      if (this.builderMode !== 'mock') {
        throw new ProjectError(
          'BUILDER_NOT_IMPLEMENTED',
          'Real builders are not available yet; select mock mode or wait for a later milestone.',
        );
      }

      context.log('stdout', `Starting labelled mock build for ${slideId}.`);
      const metadata = slide.type === 'text'
        ? await this.mockBuilder.buildText(slide, inputHash, context)
        : await this.mockBuilder.buildVideo(slide, quality, inputHash, context);
      const previousMetadata = slide.type === 'video' && quality === 'high'
        ? await this.readMetadata(slide.id)
        : null;
      const completeMetadata: StoredBuildMetadata = {
        ...metadata,
        ...(sceneSourceHash ? {
          sceneSourceHash,
          ...(quality === 'low'
            ? { lowRenderSourceHash: sceneSourceHash }
            : previousMetadata?.lowRenderSourceHash
              ? { lowRenderSourceHash: previousMetadata.lowRenderSourceHash }
              : {}),
        } : {}),
      };
      await this.store.writeTextAtomic(
        `slides/${slideId}/build/meta.json`,
        JSON.stringify(completeMetadata, null, 2),
      );
      this.statusOverrides.delete(slideId);
      this.failedInputHashes.delete(slideId);
      const currentInputHash = await this.inputHash(slide);
      const status = currentInputHash === inputHash ? 'ready' : 'stale';
      this.observedStatuses.set(slideId, status);
      this.publish('slide.status', { slideId, status });
    } catch (error) {
      if (context.signal.aborted) {
        this.statusOverrides.delete(slideId);
      } else {
        const source = slide.type === 'video' ? 'manim' : 'latex';
        const message = error instanceof Error ? error.message : 'Build failed.';
        const diagnostic = createDiagnostic('error', source, message, { slideId });
        this.diagnostics.replaceSlide(slideId, [diagnostic]);
        this.failedInputHashes.set(slideId, inputHash);
        this.setStatus(slideId, 'failed');
        this.publish('diagnostics.updated', {
          slideId,
          diagnostics: this.diagnostics.list(slideId),
        });
      }
      throw error;
    }
  }

  private async buildStatus(slideId: string): Promise<SlideBuildStatus> {
    const override = this.statusOverrides.get(slideId);
    if (override === 'building') return { status: 'building', pageCount: await this.cachedPageCount(slideId) };

    const metadata = await this.readMetadata(slideId);
    if (override === 'failed') {
      const failedHash = this.failedInputHashes.get(slideId);
      if (failedHash === null) return { status: 'failed', pageCount: metadata?.pageCount ?? null };
      const currentHash = await this.inputHash(await this.project.readSlide(slideId));
      if (currentHash === failedHash) {
        return { status: 'failed', pageCount: metadata?.pageCount ?? null };
      }
      this.statusOverrides.delete(slideId);
      this.failedInputHashes.delete(slideId);
    }
    if (!metadata) return { status: 'never-built', pageCount: null };
    const slide = await this.project.readSlide(slideId);
    const currentHash = await this.inputHash(slide);
    const outputsReady = await this.hasBuiltOutputs(slide, metadata.quality ?? 'low');
    return {
      status: currentHash === metadata.inputHash &&
        metadata.builderMode === this.builderMode &&
        outputsReady
        ? 'ready'
        : 'stale',
      pageCount: metadata.pageCount,
    };
  }

  private async cachedPageCount(slideId: string): Promise<number | null> {
    return (await this.readMetadata(slideId))?.pageCount ?? null;
  }

  private async readMetadata(slideId: string): Promise<StoredBuildMetadata | null> {
    const path = `slides/${slideId}/build/meta.json`;
    if (!(await this.store.exists(path))) return null;
    let value: unknown;
    try {
      value = JSON.parse(await this.store.readText(path));
    } catch (cause) {
      throw new ProjectError('INVALID_PROJECT', `Build metadata for ${slideId} is invalid.`, { cause });
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new ProjectError('INVALID_PROJECT', `Build metadata for ${slideId} has an invalid shape.`);
    }
    const record = value as Record<string, unknown>;
    if (
      typeof record.inputHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(record.inputHash) ||
      (record.builderMode !== 'real' && record.builderMode !== 'mock') ||
      typeof record.builtAt !== 'string' ||
      (record.pageCount !== null &&
        (!Number.isInteger(record.pageCount) || (record.pageCount as number) < 0)) ||
      (record.quality !== undefined && record.quality !== 'low' && record.quality !== 'high')
      || (record.sceneSourceHash !== undefined &&
        (typeof record.sceneSourceHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.sceneSourceHash)))
      || (record.lowRenderSourceHash !== undefined &&
        (typeof record.lowRenderSourceHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.lowRenderSourceHash)))
    ) {
      throw new ProjectError('INVALID_PROJECT', `Build metadata for ${slideId} has an invalid shape.`);
    }
    return record as unknown as StoredBuildMetadata;
  }

  private async canUseCache(
    slide: SlideMetadata,
    inputHash: string,
    quality: JobQuality,
  ): Promise<boolean> {
    const metadata = await this.readMetadata(slide.id);
    if (
      !metadata ||
      metadata.inputHash !== inputHash ||
      metadata.builderMode !== this.builderMode ||
      (slide.type === 'video' && metadata.quality !== quality)
    ) return false;
    const outputs = slide.type === 'text'
      ? [`slides/${slide.id}/build/slide.pdf`]
      : [
        `slides/${slide.id}/build/scene.${quality}.mp4`,
        `slides/${slide.id}/build/poster.png`,
      ];
    for (const output of outputs) {
      if (!(await this.store.exists(output))) return false;
    }
    return true;
  }

  private async hasBuiltOutputs(slide: SlideMetadata, quality: JobQuality): Promise<boolean> {
    if (slide.type === 'text') {
      return this.store.exists(`slides/${slide.id}/build/slide.pdf`);
    }
    return (
      await this.store.exists(`slides/${slide.id}/build/scene.${quality}.mp4`) &&
      await this.store.exists(`slides/${slide.id}/build/poster.png`)
    );
  }

  private async inputHash(slide: SlideMetadata): Promise<string> {
    const files: Record<string, string> = {};
    const slideDirectory = `slides/${slide.id}`;
    for (const relativePath of await this.store.listFiles(slideDirectory)) {
      if (relativePath === 'build' || relativePath.startsWith('build/')) continue;
      const path = `${slideDirectory}/${relativePath}`;
      files[path] = Buffer.from(await this.store.readBinary(path)).toString('base64');
    }
    if (slide.type === 'text') {
      for (const relativePath of await this.store.listFiles('template')) {
        const path = `template/${relativePath}`;
        files[path] = Buffer.from(await this.store.readBinary(path)).toString('base64');
      }
    }
    return hashInputs(files);
  }

  private async requireVerifiedVideo(slideId: string): Promise<void> {
    const slide = await this.project.readSlide(slideId);
    if (slide.type !== 'video') {
      throw new ProjectError('INVALID_SLIDE', 'Only video slides can be rendered.');
    }
    const currentHash = await videoSceneSourceHash(slide, this.store);
    const metadata = await this.readMetadata(slide.id);
    if (
      !slide.verified ||
      slide.verifiedSourceHash !== currentHash ||
      metadata?.lowRenderSourceHash !== currentHash ||
      !(await this.store.exists(`slides/${slide.id}/build/scene.low.mp4`))
    ) {
      throw new ProjectError(
        'not_verified',
        'The current video source has not been verified. Render low quality and verify it first.',
      );
    }
  }

  private progressContext(
    context: JobExecutionContext,
    step: number,
    total: number,
  ): JobExecutionContext {
    return {
      signal: context.signal,
      setProgress: (progress) => context.setProgress((step + progress) / total),
      log: (stream, line) => context.log(stream, line),
    };
  }

  private setStatus(slideId: string, status: 'building' | 'failed'): void {
    this.statusOverrides.set(slideId, status);
    this.observedStatuses.set(slideId, status);
    this.publish('slide.status', { slideId, status });
  }
}

function cancellationError(): Error {
  const error = new Error('Build was cancelled.');
  error.name = 'AbortError';
  return error;
}
