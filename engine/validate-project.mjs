#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.env.PRESENT_PROJECT_DIR || './project');
const issues = [];
const add = (severity, message, extra = {}) => issues.push({ severity, message, ...extra });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const insideRoot = (candidate, base = root) => {
  const relative = path.relative(base, candidate);
  return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
};
const validColor = (value) => typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);
const safeFilename = (value) => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value) && path.basename(value) === value && !value.includes('\\');
const sourceExtensions = new Set(['.tex', '.py', '.js', '.ts', '.html', '.svg', '.css', '.json', '.md', '.txt', '.r', '.sql', '.yaml']);
const sourceLanguages = new Set(['plaintext', 'latex', 'python', 'javascript', 'typescript', 'html', 'css', 'json', 'markdown', 'r', 'sql', 'yaml']);
const imageAsset = (rootReal, filename) => {
  const assetRoot = path.resolve(root, 'assets');
  const asset = path.resolve(assetRoot, filename);
  if (!insideRoot(asset, assetRoot) || !fs.existsSync(asset) || !fs.lstatSync(asset).isFile()) return false;
  return insideRoot(fs.realpathSync(asset), rootReal);
};
const readJson = (relative, required = true) => {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    if (required) add('error', `Missing required file: ${relative}`);
    return null;
  }
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isObject(value)) {
      add('error', `${relative} must contain a JSON object`);
      return null;
    }
    return value;
  } catch (error) {
    add('error', `Invalid JSON in ${relative}: ${error.message}`);
    return null;
  }
};

if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`Present validation failed: project directory does not exist: ${root}`);
  process.exit(2);
}

const rootReal = fs.realpathSync(root);
const manifest = readJson('project.json');
const deck = readJson('deck.json');
const theme = readJson('theme.json');
const symbols = readJson('symbols.json');

if (manifest) {
  if (manifest.format !== 'present-project') add('warning', 'project.json format is not "present-project"');
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) add('warning', 'Project name is missing or empty');
}
if (deck && !Array.isArray(deck.slides)) add('error', 'deck.json slides must be an array');
if (theme) {
  for (const key of ['background', 'surface', 'primary', 'text', 'muted']) {
    if (theme[key] !== undefined && !validColor(theme[key])) add('warning', `Theme token "${key}" is not a supported hex color`);
  }
  if (theme.name !== undefined && (typeof theme.name !== 'string' || !theme.name.trim())) add('warning', 'Theme name is empty');
}
if (symbols) {
  if (!Array.isArray(symbols.symbols)) add('error', 'symbols.json symbols must be an array');
  else {
    const symbolIds = new Set();
    for (const [index, symbol] of symbols.symbols.entries()) {
      if (!isObject(symbol)) { add('error', `Symbol at index ${index} must be an object`); continue; }
      const id = String(symbol.id || '');
      if (!id) add('error', `Symbol at index ${index} has no id`);
      else if (symbolIds.has(id)) add('error', `Duplicate symbol id: ${id}`);
      symbolIds.add(id);
    }
  }
}

const slideIds = new Set();
const directories = new Set();
let slideCount = 0;
if (deck && Array.isArray(deck.slides)) {
  for (const [index, entry] of deck.slides.entries()) {
    const label = `Slide ${index + 1}`;
    if (!isObject(entry)) { add('error', `${label} entry must be an object`); continue; }
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id) { add('error', `${label} has no valid string id`); continue; }
    if (slideIds.has(id)) add('error', `Duplicate slide id: ${id}`, { slide_id: id });
    slideIds.add(id);

    const relativeDir = typeof entry.directory === 'string' && entry.directory.trim() ? entry.directory : `slides/${id}`;
    const directory = path.resolve(root, relativeDir);
    if (!insideRoot(directory)) { add('error', `${label} directory escapes project root`, { slide_id: id }); continue; }
    if (directories.has(directory)) add('error', `${label} reuses another slide directory`, { slide_id: id });
    directories.add(directory);
    if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
      add('error', `${label} directory does not exist: ${relativeDir}`, { slide_id: id });
      continue;
    }
    const realDirectory = fs.realpathSync(directory);
    if (!insideRoot(realDirectory, rootReal)) {
      add('error', `${label} directory resolves outside project root`, { slide_id: id });
      continue;
    }
    const slideFile = path.join(directory, 'slide.json');
    if (!fs.existsSync(slideFile) || !fs.lstatSync(slideFile).isFile() || !insideRoot(fs.realpathSync(slideFile), realDirectory)) {
      add('error', `${label} is missing slide.json`, { slide_id: id });
      continue;
    }

    let slide;
    try {
      slide = JSON.parse(fs.readFileSync(slideFile, 'utf8'));
    } catch (error) {
      add('error', `Invalid JSON in ${relativeDir}/slide.json: ${error.message}`, { slide_id: id });
      continue;
    }
    if (!isObject(slide)) { add('error', `${relativeDir}/slide.json must contain an object`, { slide_id: id }); continue; }
    slideCount++;
    if (slide.id && slide.id !== id) add('warning', 'Slide file id differs from deck id', { slide_id: id });
    if (typeof slide.title !== 'string' || !slide.title.trim()) add('error', 'Slide title is empty', { slide_id: id });
    if (slide.source !== undefined && typeof slide.source !== 'string') add('error', 'Slide source must be text', { slide_id: id });
    if (slide.sourceLanguage !== undefined && !sourceLanguages.has(slide.sourceLanguage)) {
      add('error', `Unsupported source language: ${String(slide.sourceLanguage)}`, { slide_id: id });
    }
    if (slide.sourceFile !== undefined) {
      const sourceFile = slide.sourceFile;
      if (!safeFilename(sourceFile) || !sourceExtensions.has(path.extname(sourceFile).toLowerCase())) {
        add('error', 'Source file must be a supported filename inside its slide directory', { slide_id: id });
      } else {
        const sourcePath = path.resolve(directory, sourceFile);
        if (!insideRoot(sourcePath, directory)) {
          add('error', 'Source file must be a supported filename inside its slide directory', { slide_id: id });
        } else if (!fs.existsSync(sourcePath) || !fs.lstatSync(sourcePath).isFile() || !insideRoot(fs.realpathSync(sourcePath), realDirectory)) {
          add('error', `Missing source file: ${sourceFile}`, { slide_id: id });
        }
      }
    }
    if (slide.renderedMedia !== undefined) {
      const filename = slide.renderedMedia;
      if (!safeFilename(filename)) {
        add('error', 'Rendered media must reference a project asset filename', { slide_id: id });
      } else if (!imageAsset(rootReal, filename)) {
        add('error', `Missing rendered media asset: ${filename}`, { slide_id: id });
      }
    }

    if (slide.elements !== undefined && !Array.isArray(slide.elements)) {
      add('error', 'Slide elements must be an array', { slide_id: id });
      continue;
    }
    const elementIds = new Set();
    for (const [elementIndex, element] of (slide.elements || []).entries()) {
      if (!isObject(element)) { add('error', `Element ${elementIndex + 1} must be an object`, { slide_id: id }); continue; }
      const elementId = typeof element.id === 'string' ? element.id : '';
      if (!elementId) add('error', 'Element has no valid string id', { slide_id: id });
      else if (elementIds.has(elementId)) add('error', 'Duplicate element id', { slide_id: id, element_id: elementId });
      if (elementId) elementIds.add(elementId);

      if (!['eyebrow', 'title', 'subtitle', 'body', 'equation', 'cards', 'diagram', 'image'].includes(element.type)) {
        add('warning', `Unknown element type: ${String(element.type)}`, { slide_id: id, element_id: elementId || undefined });
      }
      const validGeometry = ['x', 'y', 'w', 'h'].every((key) => Number.isFinite(element[key]));
      if (!validGeometry) add('error', 'Geometry must contain numeric x, y, w, h', { slide_id: id, element_id: elementId || undefined });
      else if (element.x < 0 || element.y < 0 || element.w <= 0 || element.h <= 0 || element.x + element.w > 100 || element.y + element.h > 100) {
        add('warning', 'Element extends beyond the 16:9 slide bounds', { slide_id: id, element_id: elementId || undefined });
      }
      if (['title', 'subtitle', 'body', 'equation'].includes(element.type) && (typeof element.text !== 'string' || !element.text.trim())) {
        add('warning', 'Text element is empty', { slide_id: id, element_id: elementId || undefined });
      }
      if (element.type === 'image' && typeof element.assetUrl === 'string' && element.assetUrl) {
        if (/^(https?:|data:)/i.test(element.assetUrl)) continue;
        let rawName = '';
        try {
          rawName = decodeURIComponent(element.assetUrl.split('?')[0].split('/').pop() || '');
        } catch {
          add('error', `Missing or unsafe image asset: ${element.assetUrl}`, { slide_id: id, element_id: elementId || undefined });
          continue;
        }
        if (!safeFilename(rawName) || !imageAsset(rootReal, rawName)) {
          add('error', `Missing or unsafe image asset: ${rawName || element.assetUrl}`, { slide_id: id, element_id: elementId || undefined });
        }
      }
    }
  }
}

const errors = issues.filter((item) => item.severity === 'error').length;
const warnings = issues.filter((item) => item.severity === 'warning').length;
console.log(JSON.stringify({ project: root, slides: slideCount, valid: errors === 0, errors, warnings, issues }, null, 2));
process.exitCode = errors ? 1 : 0;
