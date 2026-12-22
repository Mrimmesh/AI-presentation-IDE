import { ProjectError } from './errors.js';
import type {
  ProjectManifest,
  SlideDepth,
  SlideMetadata,
  SlidePatch,
  SlideSummary,
  SlideType,
  TextSlide,
  VideoSlide,
} from './model.js';
import { parseSlideMetadata } from './manifest.js';
import { normalizeProjectPath, validateSlideFilename, validateSlideId } from './path-safety.js';
import type { ProjectStore } from './project-store.js';
import { ProjectService } from './project-service.js';
import { videoBuildMetadata, videoSceneSourceHash } from './video-verification.js';

const DEPTHS = new Set<SlideDepth>(['core', 'deep-dive', 'appendix']);

function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-$/g, '');
  return slug || 'slide';
}

function makeId(manifest: ProjectManifest, title: string): string {
  const prefix = manifest.slides.reduce((max, id) => {
    const value = Number(id.match(/^([0-9]+)-/)?.[1]);
    return Number.isInteger(value) ? Math.max(max, value) : max;
  }, 0) + 1;
  const base = `${String(prefix).padStart(3, '0')}-${slugify(title)}`;
  if (!manifest.slides.includes(base)) return base;
  let suffix = 2;
  while (manifest.slides.includes(`${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}

function createMetadata(id: string, title: string, type: SlideType): SlideMetadata {
  const common = {
    id,
    title,
    notes: '',
    depth: 'core' as const,
    durationSec: null,
    video: null,
  };
  if (type === 'text') {
    return { ...common, type, source: 'slide.tex', override: null };
  }
  return {
    ...common,
    type,
    scene: 'scene.py',
    sceneClass: 'Scene',
    caption: '',
    verified: false,
    verifiedSourceHash: null,
  };
}

function summary(slide: SlideMetadata): SlideSummary {
  return {
    id: slide.id,
    type: slide.type,
    title: slide.title,
    depth: slide.depth,
    status: 'never-built',
    pageCount: null,
    verified: slide.type === 'video' ? slide.verified : null,
  };
}

function serialize(slide: SlideMetadata): string {
  return JSON.stringify(slide, null, 2);
}

export class SlideService {
  constructor(
    private readonly project: ProjectService,
    private readonly store: ProjectStore,
  ) {}

  async create(type: SlideType, title: string, afterId?: string): Promise<SlideSummary> {
    if (type !== 'text' && type !== 'video') {
      throw new ProjectError('INVALID_SLIDE', 'Slide type must be text or video.');
    }
    if (typeof title !== 'string') {
      throw new ProjectError('INVALID_SLIDE', 'Slide title must be text.');
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) throw new ProjectError('INVALID_SLIDE', 'Slide title must not be empty.');
    const manifest = await this.project.readManifest();
    const index = this.insertIndex(manifest.slides, afterId);
    const id = makeId(manifest, cleanTitle);
    const metadata = createMetadata(id, cleanTitle, type);
    const directory = `slides/${id}`;
    if (await this.store.exists(directory)) {
      throw new ProjectError('SLIDE_ALREADY_EXISTS', `Slide directory already exists: ${id}`);
    }

    try {
      await this.store.writeTextAtomic(`${directory}/slide.json`, serialize(metadata));
      await this.store.writeTextAtomic(
        `${directory}/${type === 'text' ? 'slide.tex' : 'scene.py'}`,
        '',
      );
      const slides = [...manifest.slides];
      slides.splice(index, 0, id);
      await this.project.saveManifest({ ...manifest, slides });
      return summary(metadata);
    } catch (error) {
      throw new ProjectError(
        'STORAGE_ERROR',
        `Slide creation failed; inspect any incomplete files at ${directory} before retrying.`,
        { cause: error },
      );
    }
  }

  async duplicate(id: string): Promise<SlideSummary> {
    const source = await this.project.readSlide(id);
    const manifest = await this.project.readManifest();
    const newId = makeId(manifest, `${source.title} copy`);
    const directory = `slides/${newId}`;
    const metadata: SlideMetadata = source.type === 'video'
      ? { ...source, id: newId, title: `${source.title} (copy)`, verified: false }
      : { ...source, id: newId, title: `${source.title} (copy)` };
    const sourceDirectory = `slides/${source.id}`;

    if (await this.store.exists(directory)) {
      throw new ProjectError('SLIDE_ALREADY_EXISTS', `Slide directory already exists: ${newId}`);
    }

    try {
      await this.store.writeTextAtomic(`${directory}/slide.json`, serialize(metadata));
      const files = await this.store.listFiles(sourceDirectory);
      for (const relativePath of files) {
        if (relativePath === 'slide.json' || relativePath.startsWith('build/')) continue;
        const safePath = normalizeProjectPath(relativePath);
        const fullSourcePath = `${sourceDirectory}/${safePath}`;
        await this.store.writeTextAtomic(
          `${directory}/${safePath}`,
          await this.store.readText(fullSourcePath),
        );
      }
      const slides = [...manifest.slides];
      slides.splice(slides.indexOf(source.id) + 1, 0, newId);
      await this.project.saveManifest({ ...manifest, slides });
      return summary(metadata);
    } catch (error) {
      throw new ProjectError(
        'STORAGE_ERROR',
        `Slide duplication failed; inspect any incomplete files at ${directory} before retrying.`,
        { cause: error },
      );
    }
  }

  async patch(id: string, patch: SlidePatch): Promise<SlideSummary> {
    const slide = await this.project.readSlide(id);
    const allowedKeys = slide.type === 'text'
      ? ['title', 'notes', 'depth']
      : ['title', 'notes', 'depth', 'caption', 'sceneClass'];
    if (
      typeof patch !== 'object' ||
      patch === null ||
      Array.isArray(patch) ||
      Object.keys(patch).some((key) => !allowedKeys.includes(key))
    ) {
      throw new ProjectError('INVALID_SLIDE', `Patch contains fields not allowed for ${slide.type} slides.`);
    }
    const sourceChanged = slide.type === 'video' &&
      (typeof (patch as { scene?: unknown }).scene === 'string' ||
        typeof (patch as { sceneClass?: unknown }).sceneClass === 'string');
    const next: SlideMetadata = sourceChanged
      ? { ...slide, ...patch, verified: false, verifiedSourceHash: null }
      : { ...slide, ...patch };
    if (typeof patch.title === 'string') {
      next.title = patch.title.trim();
      if (!next.title) throw new ProjectError('INVALID_SLIDE', 'Slide title must not be empty.');
    }
    if (patch.depth !== undefined && !DEPTHS.has(patch.depth)) {
      throw new ProjectError('INVALID_SLIDE', 'Slide depth is invalid.');
    }
    const validated = parseSlideMetadata(serialize(next), slide.id);
    await this.store.writeTextAtomic(`slides/${slide.id}/slide.json`, serialize(validated));
    return summary(validated);
  }

  async markVideoVerified(id: string, verified: boolean): Promise<SlideSummary> {
    const slide = await this.project.readSlide(id);
    if (slide.type !== 'video') {
      throw new ProjectError('INVALID_SLIDE', 'Verification is only allowed for video slides.');
    }
    if (typeof verified !== 'boolean') {
      throw new ProjectError('INVALID_SLIDE', 'verified must be a boolean.');
    }
    const sourceHash = await videoSceneSourceHash(slide, this.store);
    if (verified) {
      const metadata = await videoBuildMetadata(slide.id, this.store);
      if (!(await this.store.exists(`slides/${slide.id}/build/scene.low.mp4`))) {
        throw new ProjectError(
          'NOT_RENDERED',
          'A low-quality render must exist before the video can be verified.',
          { details: { slideId: slide.id, quality: 'low' } },
        );
      }
      if (metadata?.lowRenderSourceHash !== sourceHash) {
        throw new ProjectError(
          'stale_render',
          'The low-quality render was built from different video source. Render low again before verifying.',
          { details: { slideId: slide.id, quality: 'low' } },
        );
      }
    }
    const next: VideoSlide = {
      ...slide,
      verified,
      verifiedSourceHash: verified ? sourceHash : null,
    };
    await this.store.writeTextAtomic(`slides/${slide.id}/slide.json`, serialize(next));
    return summary(next);
  }

  async resetVerification(id: string): Promise<void> {
    const slide = await this.project.readSlide(id);
    if (slide.type === 'video' && slide.verifiedSourceHash !== null &&
      slide.verifiedSourceHash !== await videoSceneSourceHash(slide, this.store)) {
      await this.store.writeTextAtomic(
        `slides/${slide.id}/slide.json`,
        serialize({ ...slide, verified: false, verifiedSourceHash: null }),
      );
    }
  }

  async delete(id: string): Promise<void> {
    const safeId = validateSlideId(id);
    const manifest = await this.project.readManifest();
    if (!manifest.slides.includes(safeId)) {
      throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${safeId} does not exist.`);
    }
    const next = { ...manifest, slides: manifest.slides.filter((entry) => entry !== safeId) };
    await this.project.saveManifest(next);
    try {
      await this.store.removeDirectory(`slides/${safeId}`);
    } catch (deleteError) {
      try {
        await this.project.saveManifest(manifest);
      } catch (rollbackError) {
        throw new AggregateError(
          [deleteError, rollbackError],
          `Slide ${safeId} deletion failed and its manifest rollback was incomplete.`,
        );
      }
      throw deleteError;
    }
  }

  async reorder(ids: string[]): Promise<string[]> {
    const manifest = await this.project.readManifest();
    if (
      !Array.isArray(ids) ||
      ids.length !== manifest.slides.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !manifest.slides.includes(validateSlideId(id)))
    ) {
      throw new ProjectError('INVALID_ORDER', 'Slide order must contain each existing slide exactly once.');
    }
    await this.project.saveManifest({ ...manifest, slides: [...ids] });
    return [...ids];
  }

  private insertIndex(ids: string[], afterId?: string): number {
    if (afterId === undefined) return ids.length;
    const index = ids.indexOf(validateSlideId(afterId));
    if (index < 0) throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${afterId} does not exist.`);
    return index + 1;
  }
}
