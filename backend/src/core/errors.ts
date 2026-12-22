export type ProjectErrorCode =
  | 'INVALID_PATH'
  | 'INVALID_REQUEST'
  | 'INVALID_PROJECT'
  | 'INVALID_SLIDE'
  | 'PROJECT_NOT_FOUND'
  | 'JOB_NOT_FOUND'
  | 'VIDEO_NOT_VERIFIED'
  | 'NOT_RENDERED'
  | 'stale_render'
  | 'not_verified'
  | 'CONFLICT'
  | 'WRITE_FORBIDDEN'
  | 'BINARY_FILE'
  | 'BUILDER_NOT_IMPLEMENTED'
  | 'SLIDE_NOT_FOUND'
  | 'SLIDE_ALREADY_EXISTS'
  | 'INVALID_ORDER'
  | 'STORAGE_ERROR';

export class ProjectError extends Error {
  readonly details?: Record<string, unknown> | undefined;
  constructor(
    readonly code: ProjectErrorCode,
    message: string,
    options?: ErrorOptions & { details?: Record<string, unknown> },
  ) {
    super(message, options);
    this.name = 'ProjectError';
    this.details = options?.details;
  }
}

export function asStorageError(message: string, cause: unknown): ProjectError {
  return new ProjectError('STORAGE_ERROR', message, { cause });
}
