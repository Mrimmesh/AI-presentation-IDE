import { ProjectError } from './errors.js';

const DRIVE_PREFIX = /^[a-zA-Z]:/;
const WINDOWS_INVALID = /[<>:"|?*\u0000-\u001f]/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function normalizeProjectPath(path: string): string {
  if (
    typeof path !== 'string' ||
    path.length === 0 ||
    path.includes('\0') ||
    path.includes('\\') ||
    path.startsWith('/') ||
    DRIVE_PREFIX.test(path)
  ) {
    throw new ProjectError('INVALID_PATH', 'Path must be relative to the project root.');
  }

  const parts = path.split('/');
  if (parts.some((part) =>
    part.length === 0 ||
    part === '.' ||
    part === '..' ||
    part.length > 255 ||
    WINDOWS_INVALID.test(part) ||
    /[. ]$/.test(part) ||
    WINDOWS_RESERVED.test(part)
  )) {
    throw new ProjectError('INVALID_PATH', 'Path contains an unsafe segment.');
  }

  return parts.join('/');
}

export function validateSlideId(id: string): string {
  if (
    typeof id !== 'string' ||
    id.length > 128 ||
    !/^[0-9]{3,}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
  ) {
    throw new ProjectError('INVALID_SLIDE', `Invalid slide id: ${id}`);
  }
  return id;
}

export function validateSlideFilename(filename: string): string {
  const normalized = normalizeProjectPath(filename);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(normalized)) {
    throw new ProjectError('INVALID_PATH', 'Slide source filenames must be portable filenames.');
  }
  return normalized;
}
