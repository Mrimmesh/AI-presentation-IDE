import { asStorageError, ProjectError } from './errors.js';
import type { ProjectManifest, ProjectSnapshot, SlideMetadata, SlideSummary } from './model.js';
import { parseManifest, parseSlideMetadata, defaultManifest } from './manifest.js';
import { normalizeProjectPath, validateSlideId } from './path-safety.js';
import type { ProjectStore } from './project-store.js';
import { videoSceneSourceHash } from './video-verification.js';

const manifestPath = 'slideforge.json';
const defaultPreamble = [
  '\\usetheme{default}',
  '\\usepackage{tikz}',
  '\\usepackage{pgfplots}',
  '\\usepackage{xcolor}',
  '\\usepackage{amsmath}',
  '',
].join('\n');

export class ProjectService {
  constructor(private readonly store: ProjectStore) {}

  async open(): Promise<ProjectSnapshot> {
    const manifest = await this.readManifest();
    const slides: SlideSummary[] = [];

    for (const id of manifest.slides) {
      const metadata = await this.readSlide(id);
      slides.push({
        id: metadata.id,
        type: metadata.type,
        title: metadata.title,
        depth: metadata.depth,
        status: 'never-built',
        pageCount: null,
        verified: metadata.type === 'video' ? metadata.verified : null,
      });
    }
    return { manifest, slides };
  }

  async readManifest(): Promise<ProjectManifest> {
    try {
      if (!(await this.store.exists(manifestPath))) {
        throw new ProjectError('PROJECT_NOT_FOUND', 'slideforge.json was not found in the project root.');
      }
      return parseManifest(await this.store.readText(normalizeProjectPath(manifestPath)));
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw asStorageError('Could not read the project manifest.', error);
    }
  }

  async readSlide(id: string): Promise<SlideMetadata> {
    const safeId = validateSlideId(id);
    try {
      const metadata = parseSlideMetadata(
        await this.store.readText(`slides/${safeId}/slide.json`),
        safeId,
      );
      const filenames = metadata.type === 'text'
        ? [metadata.source, metadata.override].filter((name) => name !== null)
        : [metadata.scene];
      for (const filename of filenames) {
        if (!(await this.store.exists(`slides/${safeId}/${filename}`))) {
          throw new ProjectError('INVALID_SLIDE', `Slide ${safeId} source file is missing: ${filename}`);
        }
      }
      if (metadata.type === 'video' && metadata.verified) {
        if (metadata.verifiedSourceHash === null) {
          return { ...metadata, verified: false };
        }
        const sourceHash = await videoSceneSourceHash(metadata, this.store);
        return {
          ...metadata,
          verified: metadata.verifiedSourceHash === sourceHash,
        };
      }
      return metadata;
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${safeId} could not be read.`, { cause: error });
    }
  }

  async create(title: string, author = ''): Promise<ProjectSnapshot> {
    const manifest = defaultManifest(title, author);
    try {
      if (
        await this.store.exists(manifestPath) ||
        await this.store.exists('template') ||
        await this.store.exists('slides')
      ) {
        throw new ProjectError('INVALID_PROJECT', 'The selected directory already contains project data.');
      }
      try {
        await this.store.writeTextAtomic('template/preamble.tex', defaultPreamble);
        await this.store.writeTextAtomic(manifestPath, JSON.stringify(manifest, null, 2));
      } catch (writeError) {
        try {
          if (await this.store.exists('template/preamble.tex')) {
            const currentPreamble = await this.store.readText('template/preamble.tex');
            if (currentPreamble !== defaultPreamble) {
              throw new Error('Template preamble changed during project creation rollback.');
            }
            await this.store.removeFile('template/preamble.tex');
          }
          if (await this.store.exists('template')) {
            await this.store.removeEmptyDirectory('template');
          }
        } catch (cleanupError) {
          throw new AggregateError(
            [writeError, cleanupError],
            'Project creation failed and its template cleanup was incomplete.',
          );
        }
        throw writeError;
      }
      return { manifest, slides: [] };
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw asStorageError('Could not create the project.', error);
    }
  }

  async saveManifest(manifest: ProjectManifest): Promise<void> {
    try {
      const validated = parseManifest(JSON.stringify(manifest));
      await this.store.writeTextAtomic(manifestPath, JSON.stringify(validated, null, 2));
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw asStorageError('Could not save slideforge.json.', error);
    }
  }
}
