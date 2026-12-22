import { ProjectError } from './errors.js';
import type { ProjectManifest, SlideDepth, SlideMetadata } from './model.js';
import { validateSlideFilename, validateSlideId } from './path-safety.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function parseJsonObject(contents: string, label: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch (cause) {
    throw new ProjectError('INVALID_PROJECT', `${label} is not valid JSON.`, { cause });
  }
  if (!isRecord(value)) {
    throw new ProjectError('INVALID_PROJECT', `${label} must contain a JSON object.`);
  }
  return value;
}

export function parseManifest(contents: string): ProjectManifest {
  const value = parseJsonObject(contents, 'slideforge.json');
  if (
    !hasOnlyKeys(value, ['version', 'title', 'author', 'slides', 'settings']) ||
    value.version !== 1 ||
    typeof value.title !== 'string' ||
    value.title.trim().length === 0 ||
    typeof value.author !== 'string' ||
    !Array.isArray(value.slides) ||
    !isRecord(value.settings)
  ) {
    throw new ProjectError('INVALID_PROJECT', 'slideforge.json does not match version 1.');
  }

  const ids = value.slides.map((entry) => {
    if (typeof entry !== 'string') {
      throw new ProjectError('INVALID_PROJECT', 'Project slide ids must be strings.');
    }
    try {
      return validateSlideId(entry);
    } catch (cause) {
      throw new ProjectError('INVALID_PROJECT', `Invalid project slide id: ${entry}`, { cause });
    }
  });
  if (new Set(ids).size !== ids.length) {
    throw new ProjectError('INVALID_PROJECT', 'Project slide ids must be unique.');
  }

  const settings = value.settings;
  if (
    !hasOnlyKeys(settings, ['aspectRatio', 'previewVideoQuality', 'finalVideoQuality']) ||
    settings.aspectRatio !== '16:9' ||
    settings.previewVideoQuality !== 'low' ||
    settings.finalVideoQuality !== 'high'
  ) {
    throw new ProjectError('INVALID_PROJECT', 'Project settings do not match version 1.');
  }

  return {
    version: 1,
    title: value.title,
    author: value.author,
    slides: ids,
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
    },
  };
}

export function parseSlideMetadata(contents: string, expectedId: string): SlideMetadata {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch (cause) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} metadata is not valid JSON.`, { cause });
  }
  if (!isRecord(value)) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} metadata must be an object.`);
  }
  const commonKeys = [
    'id',
    'type',
    'title',
    'notes',
    'depth',
    'durationSec',
    'video',
  ];
  const allowedKeys = value.type === 'text'
    ? [...commonKeys, 'source', 'override']
    : [...commonKeys, 'scene', 'sceneClass', 'caption', 'verified', 'verifiedSourceHash'];
  if (!hasOnlyKeys(value, allowedKeys)) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} contains unsupported fields.`);
  }

  const id = typeof value.id === 'string' ? validateSlideId(value.id) : '';
  if (
    id !== expectedId ||
    typeof value.title !== 'string' ||
    value.title.trim().length === 0 ||
    typeof value.notes !== 'string' ||
    (value.durationSec !== null &&
      (typeof value.durationSec !== 'number' ||
        !Number.isFinite(value.durationSec) ||
        value.durationSec <= 0)) ||
    value.video !== null
  ) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} metadata is invalid.`);
  }

  if (value.depth !== 'core' && value.depth !== 'deep-dive' && value.depth !== 'appendix') {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} has an invalid depth.`);
  }
  const depth: SlideDepth = value.depth;
  const base = {
    id,
    title: value.title,
    notes: value.notes,
    depth,
    durationSec: value.durationSec,
    video: value.video,
  };
  if (value.type === 'text') {
    if (
      typeof value.source !== 'string' ||
      typeof value.override !== 'string' && value.override !== null
    ) {
      throw new ProjectError('INVALID_SLIDE', `Text slide ${id} needs source and override fields.`);
    }
    return {
      ...base,
      type: 'text',
      source: validateSlideFilename(value.source),
      override: value.override === null ? null : validateSlideFilename(value.override),
    };
  }

  if (
    value.type === 'video' &&
    typeof value.scene === 'string' &&
    typeof value.sceneClass === 'string' &&
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.sceneClass) &&
    typeof value.caption === 'string' &&
    typeof value.verified === 'boolean' &&
    (value.verifiedSourceHash === undefined ||
      value.verifiedSourceHash === null ||
      typeof value.verifiedSourceHash === 'string' && /^[a-f0-9]{64}$/.test(value.verifiedSourceHash))
  ) {
    return {
      ...base,
      type: 'video',
      scene: validateSlideFilename(value.scene),
      sceneClass: value.sceneClass,
      caption: value.caption,
      verified: value.verified,
      verifiedSourceHash: value.verifiedSourceHash ?? null,
    };
  }

  throw new ProjectError('INVALID_SLIDE', `Slide ${id} has an unsupported type or fields.`);
}

export function defaultManifest(title: string, author = ''): ProjectManifest {
  if (typeof title !== 'string' || typeof author !== 'string') {
    throw new ProjectError('INVALID_PROJECT', 'Project title and author must be text.');
  }
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    throw new ProjectError('INVALID_PROJECT', 'Project title must not be empty.');
  }
  return {
    version: 1,
    title: cleanTitle,
    author,
    slides: [],
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
    },
  };
}
