import { randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rmdir,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import {
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { ProjectError } from './errors.js';
import { normalizeProjectPath, validateSlideId } from './path-safety.js';

const STORE_TOKEN = Symbol('NodeProjectStore');

function isWithin(candidate, root) {
  const relativePath = relative(root, candidate);
  return relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`) &&
    !isAbsolute(relativePath);
}

export class NodeProjectStore {
  #rootPath;
  #rootRealPath;
  #beforeAtomicRename;

  constructor(rootPath, rootRealPath, constructionToken, beforeAtomicRename) {
    if (constructionToken !== STORE_TOKEN) {
      throw new ProjectError('INVALID_PROJECT', 'Use NodeProjectStore.open() to create a project store.');
    }
    this.#rootPath = rootPath;
    this.#rootRealPath = rootRealPath;
    this.#beforeAtomicRename = beforeAtomicRename;
  }

  static async open(rootDirectory, { createIfMissing = false, beforeAtomicRename } = {}) {
    const rootPath = resolve(rootDirectory);
    if (createIfMissing) await mkdir(rootPath, { recursive: true });
    const rootRealPath = await realpath(rootPath);
    const stats = await lstat(rootRealPath);
    if (!stats.isDirectory()) {
      throw new ProjectError('INVALID_PROJECT', 'Project root must be a directory.');
    }
    return new NodeProjectStore(rootPath, rootRealPath, STORE_TOKEN, beforeAtomicRename);
  }

  async readText(path) {
    const target = await this.#existingPath(path);
    const stats = await lstat(target);
    if (!stats.isFile()) {
      throw new ProjectError('INVALID_PATH', 'Only regular project files can be read.');
    }
    return readFile(target, 'utf8');
  }

  async readBinary(path) {
    const target = await this.#existingPath(path);
    const stats = await lstat(target);
    if (!stats.isFile()) {
      throw new ProjectError('INVALID_PATH', 'Only regular project files can be read.');
    }
    return readFile(target);
  }

  async writeTextAtomic(path, contents) {
    await this.#writeAtomic(path, contents, 'utf8');
  }

  async writeBinaryAtomic(path, contents) {
    await this.#writeAtomic(path, contents);
  }

  async #writeAtomic(path, contents, encoding) {
    const normalized = normalizeProjectPath(path);
    const target = this.#resolve(normalized);
    await this.#assertNoSymlinkComponents(target);
    await this.#assertNearestExistingParentIsInside(dirname(target));
    await mkdir(dirname(target), { recursive: true });
    await this.#assertInside(await realpath(dirname(target)));

    try {
      const current = await lstat(target);
      if (current.isDirectory()) {
        throw new ProjectError('INVALID_PATH', 'Cannot replace a directory with a file.');
      }
      await this.#assertInside(await realpath(target));
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      if (error?.code !== 'ENOENT') throw error;
    }

    const temp = join(dirname(target), `.slideforge-${randomUUID()}.tmp`);
    try {
      await writeFile(temp, contents, {
        ...(encoding ? { encoding } : {}),
        flag: 'wx',
      });
      await this.#beforeAtomicRename?.(temp, target);
      await rename(temp, target);
    } catch (writeError) {
      try {
        await rm(temp, { force: true });
      } catch (cleanupError) {
        throw new AggregateError(
          [writeError, cleanupError],
          'Atomic write failed and its temporary file could not be removed.',
        );
      }
      throw writeError;
    }
  }

  async exists(path) {
    try {
      await this.#existingPath(path);
      return true;
    } catch (error) {
      if (error?.code === 'ENOENT') return false;
      throw error;
    }
  }

  async listFiles(directory = '') {
    const base = directory === '' ? this.#rootRealPath : await this.#existingPath(directory);
    if (!(await lstat(base)).isDirectory()) {
      throw new ProjectError('INVALID_PATH', 'Only project directories can be listed.');
    }
    const files = [];
    const visit = async (current) => {
      await this.#assertNoSymlinkComponents(current);
      const currentRealPath = await realpath(current);
      await this.#assertInside(currentRealPath);
      if (!(await lstat(current).then((stats) => stats.isDirectory()))) {
        throw new ProjectError('INVALID_PATH', 'Project source tree changed while it was being listed.');
      }
      for (const entry of await readdir(current, { withFileTypes: true })) {
        const absolute = join(current, entry.name);
        if (entry.isSymbolicLink()) {
          throw new ProjectError('INVALID_PATH', 'Symbolic links are not allowed in project source trees.');
        } else if (entry.isDirectory()) {
          await visit(absolute);
        } else if (entry.isFile()) {
          files.push(relative(base, absolute).split(sep).join('/'));
        }
      }
    };
    await visit(base);
    return files.sort();
  }

  async removeFile(path) {
    const target = await this.#existingPath(path);
    if (!(await lstat(target)).isFile()) {
      throw new ProjectError('INVALID_PATH', 'Only regular project files can be removed.');
    }
    await unlink(target);
  }

  async removeEmptyDirectory(directory) {
    const normalized = normalizeProjectPath(directory);
    if (normalized !== 'template') {
      throw new ProjectError('INVALID_PATH', 'Only the template directory can be removed when empty.');
    }
    const target = await this.#existingPath(normalized);
    if (!(await lstat(target)).isDirectory()) {
      throw new ProjectError('INVALID_PATH', 'Only an empty project directory can be removed.');
    }
    await rmdir(target);
  }

  async removeDirectory(directory) {
    const normalized = normalizeProjectPath(directory);
    if (normalized !== 'template' && !/^slides\/[0-9]{3,}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) {
      throw new ProjectError('INVALID_PATH', 'Only an individual slide or template directory can be removed.');
    }
    if (normalized.startsWith('slides/')) validateSlideId(normalized.slice('slides/'.length));
    const target = await this.#existingPath(normalized);
    if (!(await lstat(target)).isDirectory()) {
      throw new ProjectError('INVALID_PATH', 'Only project directories can be removed.');
    }
    await rm(target, { recursive: true, force: false });
  }

  #resolve(path) {
    const normalized = normalizeProjectPath(path);
    const target = resolve(this.#rootPath, ...normalized.split('/'));
    if (!isWithin(target, this.#rootPath)) {
      throw new ProjectError('INVALID_PATH', 'Path escapes the project root.');
    }
    return target;
  }

  async #existingPath(path) {
    const target = this.#resolve(path);
    await this.#assertNoSymlinkComponents(target);
    const resolved = await realpath(target);
    await this.#assertInside(resolved);
    return resolved;
  }

  async #assertNearestExistingParentIsInside(parent) {
    let current = parent;
    while (true) {
      try {
        await this.#assertNoSymlinkComponents(current);
        await this.#assertInside(await realpath(current));
        return;
      } catch (error) {
        if (error instanceof ProjectError) throw error;
        if (error?.code !== 'ENOENT') throw error;
        const next = dirname(current);
        if (next === current) throw error;
        current = next;
      }
    }
  }

  async #assertNoSymlinkComponents(target) {
    const relativePath = relative(this.#rootPath, target);
    let current = this.#rootPath;
    for (const component of relativePath.split(sep)) {
      if (!component) continue;
      current = join(current, component);
      try {
        if ((await lstat(current)).isSymbolicLink()) {
          throw new ProjectError('INVALID_PATH', 'Symbolic links are not allowed in project paths.');
        }
      } catch (error) {
        if (error instanceof ProjectError) throw error;
        if (error?.code === 'ENOENT') return;
        throw error;
      }
    }
  }

  #assertInside(candidate) {
    if (candidate !== this.#rootRealPath && !isWithin(candidate, this.#rootRealPath)) {
      throw new ProjectError('INVALID_PATH', 'Resolved path escapes the project root.');
    }
  }
}
