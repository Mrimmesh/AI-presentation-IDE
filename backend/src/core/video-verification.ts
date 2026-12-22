import { createHash } from 'node:crypto';
import { ProjectError } from './errors.js';
import type { ProjectStore } from './project-store.js';
import type { VideoSlide } from './model.js';

export async function videoSceneSourceHash(
  slide: VideoSlide,
  store: ProjectStore,
): Promise<string> {
  const contents = await store.readBinary(`slides/${slide.id}/${slide.scene}`);
  const digest = createHash('sha256');
  digest.update(slide.scene, 'utf8');
  digest.update('\0');
  digest.update(slide.sceneClass, 'utf8');
  digest.update('\0');
  digest.update(contents);
  return digest.digest('hex');
}

export async function videoBuildMetadata(
  slideId: string,
  store: ProjectStore,
): Promise<Record<string, unknown> | null> {
  const path = `slides/${slideId}/build/meta.json`;
  if (!(await store.exists(path))) return null;
  try {
    const value: unknown = JSON.parse(await store.readText(path));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('Build metadata must be an object.');
    }
    return value as Record<string, unknown>;
  } catch (cause) {
    throw new ProjectError('INVALID_PROJECT', `Build metadata for ${slideId} is invalid.`, { cause });
  }
}
