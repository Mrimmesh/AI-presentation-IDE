import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULTS = {
  'project.json': { name: 'Untitled presentation', version: 1, format: 'present-project' },
  'deck.json': { slides: [] },
  'theme.json': { name: 'Midnight Lime', background: '#141817', primary: '#c7f36b' },
  'symbols.json': { version: 1, symbols: [] }
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const inside = (root, candidate) => {
  const rel = path.relative(root, candidate);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
};
const digest = (entries) => {
  const hash = crypto.createHash('sha256');
  for (const [name, content] of entries.sort(([a], [b]) => a.localeCompare(b))) {
    hash.update(name).update('\0').update(content).update('\0');
  }
  return hash.digest('hex');
};

function projectPath(root, relative, { mustExist = false } = {}) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) throw new Error('Unsafe project path: ' + String(relative));
  const resolved = path.resolve(root, relative);
  if (!inside(root, resolved)) throw new Error('Project path escapes root: ' + relative);
  if (mustExist && !fs.existsSync(resolved)) throw new Error('Project path does not exist: ' + relative);
  if (fs.existsSync(resolved)) {
    const realRoot = fs.realpathSync(root);
    const realPath = fs.realpathSync(resolved);
    if (!inside(realRoot, realPath)) throw new Error('Project path resolves outside root: ' + relative);
  } else {
    let parent = path.dirname(resolved);
    while (!fs.existsSync(parent) && inside(root, parent)) parent = path.dirname(parent);
    if (fs.existsSync(parent)) {
      const realRoot = fs.realpathSync(root);
      const realParent = fs.realpathSync(parent);
      if (realParent !== realRoot && !inside(realRoot, realParent)) throw new Error('Project parent resolves outside root: ' + relative);
    }
  }
  return resolved;
}

function readRegularFile(root, relative) {
  const file = projectPath(root, relative, { mustExist: true });
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected a regular file: ' + relative);
  return fs.readFileSync(file);
}

function parseObject(root, relative) {
  let value;
  try { value = JSON.parse(readRegularFile(root, relative).toString('utf8')); }
  catch (error) { throw new Error('Cannot read ' + relative + ': ' + error.message); }
  if (!isObject(value)) throw new Error(relative + ' must contain a JSON object');
  return value;
}

export function ensureProject(rootInput) {
  const root = path.resolve(rootInput);
  fs.mkdirSync(root, { recursive: true });
  for (const [relative, value] of Object.entries(DEFAULTS)) {
    const file = path.join(root, relative);
    if (!fs.existsSync(file)) {
      try { fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error('Project manifest cannot be a symbolic link: ' + relative);
  }
  return root;
}

function loadRaw(root) {
  const manifest = parseObject(root, 'project.json');
  const deck = parseObject(root, 'deck.json');
  const theme = parseObject(root, 'theme.json');
  const symbols = parseObject(root, 'symbols.json');
  if (!Array.isArray(deck.slides)) throw new Error('deck.json slides must be an array');
  const slides = [];
  const revisionEntries = [
    ['project.json', readRegularFile(root, 'project.json')],
    ['deck.json', readRegularFile(root, 'deck.json')],
    ['theme.json', readRegularFile(root, 'theme.json')],
    ['symbols.json', readRegularFile(root, 'symbols.json')]
  ];
  for (const entry of deck.slides) {
    if (!isObject(entry) || typeof entry.id !== 'string' || !entry.id.trim()) throw new Error('Every deck slide needs a non-empty string id');
    const directory = typeof entry.directory === 'string' && entry.directory.trim() ? entry.directory : 'slides/' + entry.id;
    const dir = projectPath(root, directory, { mustExist: true });
    if (!fs.statSync(dir).isDirectory()) throw new Error('Slide directory is not a directory: ' + directory);
    const slideRelative = path.posix.join(directory.replaceAll('\\', '/'), 'slide.json');
    const slideBuffer = readRegularFile(root, slideRelative);
    let slide;
    try { slide = JSON.parse(slideBuffer.toString('utf8')); }
    catch (error) { throw new Error('Cannot read ' + slideRelative + ': ' + error.message); }
    if (!isObject(slide)) throw new Error(slideRelative + ' must contain a JSON object');
    slides.push({ entry, directory, slide });
    revisionEntries.push([slideRelative, slideBuffer]);
  }
  const assetsRoot = path.join(root, 'assets');
  if (fs.existsSync(assetsRoot)) {
    const assetsStat = fs.lstatSync(assetsRoot);
    const realRoot = fs.realpathSync(root);
    const realAssetsRoot = fs.realpathSync(assetsRoot);
    if (!assetsStat.isDirectory() || assetsStat.isSymbolicLink() || !inside(realRoot, realAssetsRoot)) throw new Error('Asset directory must be a real directory inside the project');
    for (const name of fs.readdirSync(assetsRoot).sort()) {
      const assetPath = path.join(assetsRoot, name);
      const assetStat = fs.lstatSync(assetPath);
      if (!assetStat.isFile() || assetStat.isSymbolicLink()) throw new Error('Project asset must be a regular file: ' + name);
      revisionEntries.push(['assets/' + name, fs.readFileSync(assetPath)]);
    }
  }
  return { manifest, deck, theme, symbols, slides, revision: digest(revisionEntries) };
}

export function readAgentProject(rootInput) {
  const root = path.resolve(rootInput);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Project directory does not exist: ' + root);
  const raw = loadRaw(root);
  return {
    manifest: raw.manifest,
    deck: raw.deck,
    theme: raw.theme,
    symbols: raw.symbols,
    slides: raw.slides.map(({ entry, directory, slide }) => ({ ...slide, id: entry.id, directory }))
  };
}

export function readProjectSnapshot(rootInput) {
  const root = ensureProject(rootInput);
  const raw = loadRaw(root);
  const slides = raw.slides.map(({ entry, slide }) => ({
    ...slide,
    id: entry.id,
    elements: Array.isArray(slide.elements) ? slide.elements : [],
    title: slide.title || entry.title || 'Untitled slide',
    type: slide.type || 'Content',
    background: slide.background || raw.theme.background || '#141817',
    notes: slide.notes || '',
    source: slide.source || ''
  }));
  const theme = {
    ...raw.theme,
    displayFont: raw.theme.displayFont || raw.theme.fonts?.display || 'Space Grotesk',
    bodyFont: raw.theme.bodyFont || raw.theme.fonts?.body || 'DM Sans',
    surface: raw.theme.surface || '#202824',
    text: raw.theme.text || '#f4f4ed',
    muted: raw.theme.muted || '#a0aaa0'
  };
  return { name: raw.manifest.name || 'Untitled presentation', theme, slides, _revision: raw.revision };
}

function slug(value) {
  return String(value || 'slide').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 36) || 'slide';
}

function stageAndCommit(root, files) {
  const transactionId = crypto.randomUUID();
  const staged = [];
  const committed = [];
  try {
    for (const item of files) {
      const destination = projectPath(root, item.path);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      projectPath(root, item.path);
      const stat = fs.existsSync(destination) ? fs.lstatSync(destination) : null;
      if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error('Refusing to replace non-regular file: ' + item.path);
      const backup = stat ? fs.readFileSync(destination) : null;
      const temporary = destination + '.' + transactionId + '.tmp';
      const fd = fs.openSync(temporary, 'wx', 0o600);
      try { fs.writeFileSync(fd, item.content); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      staged.push({ path: item.path, destination, temporary, backup });
    }
    for (const item of staged) {
      fs.renameSync(item.temporary, item.destination);
      committed.push(item);
    }
  } catch (error) {
    for (const item of committed.reverse()) {
      try {
        if (item.backup === null) fs.rmSync(item.destination, { force: true });
        else {
          const restore = item.destination + '.' + transactionId + '.restore';
          fs.writeFileSync(restore, item.backup, { flag: 'wx', mode: 0o600 });
          fs.renameSync(restore, item.destination);
        }
      } catch { /* Preserve the original failure; recovery may need inspection. */ }
    }
    throw error;
  } finally {
    for (const item of staged) {
      try { fs.rmSync(item.temporary, { force: true }); } catch { /* best-effort temp cleanup */ }
    }
  }
}

export function writeProjectSnapshot(rootInput, data, { expectedRevision } = {}) {
  const root = ensureProject(rootInput);
  if (!isObject(data)) throw new Error('Project payload must be a JSON object');
  if (!Array.isArray(data.slides)) throw new Error('Project slides must be an array');
  if (data.slides.length > 500) throw new Error('A project cannot contain more than 500 slides');
  const current = loadRaw(root);
  if (expectedRevision !== undefined && expectedRevision !== null && expectedRevision !== current.revision) {
    const error = new Error('The project changed since it was loaded. Fetch the latest project before saving.');
    error.code = 'PROJECT_CONFLICT';
    error.currentRevision = current.revision;
    throw error;
  }
  const seenIds = new Set();
  const seenDirectories = new Set();
  const existingById = new Map(current.slides.map(({ entry, directory, slide }) => [entry.id, { directory, slide }]));
  const fileWrites = [];
  const deckEntries = [];
  for (const [index, slide] of data.slides.entries()) {
    if (!isObject(slide)) throw new Error('Slide ' + (index + 1) + ' must be an object');
    const id = typeof slide.id === 'string' ? slide.id.trim() : '';
    if (!id || id.length > 128) throw new Error('Slide ' + (index + 1) + ' needs an id between 1 and 128 characters');
    if (seenIds.has(id)) throw new Error('Duplicate slide id: ' + id);
    seenIds.add(id);
    if (!Array.isArray(slide.elements)) throw new Error('Slide ' + id + ' elements must be an array');
    let directory = existingById.get(id)?.directory;
    if (!directory) {
      const suffix = crypto.createHash('sha256').update(id).digest('hex').slice(0, 8);
      directory = 'slides/' + slug(slide.title) + '-' + suffix;
      let counter = 1;
      while (fs.existsSync(projectPath(root, directory))) directory = 'slides/' + slug(slide.title) + '-' + suffix + '-' + counter++;
    }
    const dirPath = projectPath(root, directory);
    if (seenDirectories.has(dirPath)) throw new Error('Two slides resolve to the same directory: ' + directory);
    seenDirectories.add(dirPath);
    if (fs.existsSync(dirPath)) {
      const stat = fs.lstatSync(dirPath);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Slide directory must be a real directory: ' + directory);
      const realRoot = fs.realpathSync(root);
      const realDir = fs.realpathSync(dirPath);
      if (!inside(realRoot, realDir)) throw new Error('Slide directory resolves outside project root: ' + directory);
    }
    const previous = existingById.get(id)?.slide || {};
    const persistedSlide = { ...previous, ...slide, id };
    const slideRelative = path.posix.join(directory.replaceAll('\\', '/'), 'slide.json');
    fileWrites.push({ path: slideRelative, content: JSON.stringify(persistedSlide, null, 2) + '\n' });
    deckEntries.push({ ...(current.slides.find((item) => item.entry.id === id)?.entry || {}), id, directory, title: persistedSlide.title || slide.title || 'Untitled slide' });
  }
  const manifest = { ...current.manifest, name: typeof data.name === 'string' ? data.name : current.manifest.name };
  const theme = isObject(data.theme) ? { ...current.theme, ...data.theme } : current.theme;
  const deck = { ...current.deck, slides: deckEntries };
  fileWrites.push({ path: 'project.json', content: JSON.stringify(manifest, null, 2) + '\n' });
  fileWrites.push({ path: 'theme.json', content: JSON.stringify(theme, null, 2) + '\n' });
  fileWrites.push({ path: 'deck.json', content: JSON.stringify(deck, null, 2) + '\n' });
  stageAndCommit(root, fileWrites);
  const saved = loadRaw(root);
  return {
    revision: saved.revision,
    slideCount: saved.slides.length,
    preservedDirectories: saved.slides.filter(({ entry, directory }) => current.slides.some((old) => old.entry.id === entry.id && old.directory === directory)).length
  };
}
