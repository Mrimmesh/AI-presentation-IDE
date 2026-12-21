import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function safeFile(root, relative) {
  const target = path.resolve(root, relative);
  if (!isInside(root, target)) throw new Error('Unsafe project path: ' + relative);
  const stat = fs.lstatSync(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected regular file: ' + relative);
  if (!isInside(root, fs.realpathSync(target))) throw new Error('File resolves outside project: ' + relative);
  return target;
}

// Hashes project manifests, ordered slide JSON, and local asset bytes.
export function computeProjectRevision(projectDirectory) {
  const root = fs.realpathSync(path.resolve(projectDirectory));
  const deckFile = safeFile(root, 'deck.json');
  const deck = JSON.parse(fs.readFileSync(deckFile, 'utf8'));
  if (!Array.isArray(deck.slides)) throw new Error('deck.json slides must be an array');
  const paths = ['project.json', 'deck.json', 'theme.json', 'symbols.json'];
  for (const slide of deck.slides) {
    if (!slide || typeof slide.id !== 'string' || !slide.id.trim()) throw new Error('Every slide needs a stable id');
    const directory = slide.directory || 'slides/' + slide.id;
    const dir = path.resolve(root, directory);
    if (!isInside(root, dir) || !isInside(root, fs.realpathSync(dir))) throw new Error('Unsafe slide directory: ' + directory);
    paths.push(path.posix.join(directory.replaceAll('\\', '/'), 'slide.json'));
  }
  const assets = path.join(root, 'assets');
  if (fs.existsSync(assets)) {
    const stat = fs.lstatSync(assets);
    if (!stat.isDirectory() || stat.isSymbolicLink() || !isInside(root, fs.realpathSync(assets))) throw new Error('Unsafe assets directory');
    for (const name of fs.readdirSync(assets).sort()) paths.push(path.posix.join('assets', name));
  }
  const hash = crypto.createHash('sha256');
  for (const relative of [...new Set(paths)].sort()) {
    hash.update(relative).update('\0').update(fs.readFileSync(safeFile(root, relative))).update('\0');
  }
  return hash.digest('hex');
}

// Call before applying a save. A stale editor must reload/reconcile, never overwrite silently.
export function assertProjectRevision(projectDirectory, expectedRevision) {
  const currentRevision = computeProjectRevision(projectDirectory);
  if (expectedRevision && expectedRevision !== currentRevision) {
    const error = new Error('Project changed since it was loaded. Reload or reconcile before saving.');
    error.code = 'PROJECT_CONFLICT';
    error.currentRevision = currentRevision;
    throw error;
  }
  return currentRevision;
}
