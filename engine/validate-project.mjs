#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.env.PRESENT_PROJECT_DIR || './project');
const issues = [];
const add = (severity, message, extra = {}) => issues.push({ severity, message, ...extra });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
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
const insideRoot = (candidate) => {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
};
const validColor = (value) => typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);

if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`Present validation failed: project directory does not exist: ${root}`);
  process.exit(2);
}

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
    const dir = path.resolve(root, relativeDir);
    if (!insideRoot(dir)) { add('error', `${label} directory escapes project root`, { slide_id: id }); continue; }
    if (directories.has(dir)) add('error', `${label} reuses another slide directory`, { slide_id: id });
    directories.add(dir);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      add('error', `${label} directory does not exist: ${relativeDir}`, { slide_id: id });
      continue;
    }
    const realDir = fs.realpathSync(dir);
    if (!insideRoot(realDir)) { add('error', `${label} directory resolves outside project root`, { slide_id: id }); continue; }
    const slideFile = path.join(dir, 'slide.json');
    if (!fs.existsSync(slideFile)) { add('error', `${label} is missing slide.json`, { slide_id: id }); continue; }

    let slide;
    try { slide = JSON.parse(fs.readFileSync(slideFile, 'utf8')); }
    catch (error) {
      add('error', `Invalid JSON in ${relativeDir}/slide.json: ${error.message}`, { slide_id: id });
      continue;
    }
    if (!isObject(slide)) { add('error', `${relativeDir}/slide.json must contain an object`, { slide_id: id }); continue; }
    slideCount++;
    if (slide.id && slide.id !== id) add('warning', 'Slide file id differs from deck id', { slide_id: id });
    if (typeof slide.title !== 'string' || !slide.title.trim()) add('error', 'Slide title is empty', { slide_id: id });
    if (!Array.isArray(slide.elements)) {
      add('error', 'Slide elements must be an array', { slide_id: id });
      continue;
    }

    const elementIds = new Set();
    for (const [elementIndex, el] of slide.elements.entries()) {
      if (!isObject(el)) { add('error', `Element ${elementIndex + 1} must be an object`, { slide_id: id }); continue; }
      const elementId = typeof el.id === 'string' ? el.id : '';
      if (!elementId) add('error', 'Element has no valid string id', { slide_id: id });
      else if (elementIds.has(elementId)) add('error', 'Duplicate element id', { slide_id: id, element_id: elementId });
      if (elementId) elementIds.add(elementId);
      if (!['eyebrow','title','subtitle','body','equation','cards','diagram','image'].includes(el.type)) {
        add('warning', `Unknown element type: ${String(el.type)}`, { slide_id: id, element_id: elementId || undefined });
      }
      const validGeometry = ['x', 'y', 'w', 'h'].every((key) => Number.isFinite(el[key]));
      if (!validGeometry) add('error', 'Geometry must contain numeric x, y, w, h', { slide_id: id, element_id: elementId || undefined });
      else if (el.x < 0 || el.y < 0 || el.w <= 0 || el.h <= 0 || el.x + el.w > 100 || el.y + el.h > 100) {
        add('warning', 'Element extends beyond the 16:9 slide bounds', { slide_id: id, element_id: elementId || undefined });
      }
      if (['title','subtitle','body','equation'].includes(el.type) && (typeof el.text !== 'string' || !el.text.trim())) {
        add('warning', 'Text element is empty', { slide_id: id, element_id: elementId || undefined });
      }
      if (el.type === 'image' && typeof el.assetUrl === 'string' && el.assetUrl) {
        if (/^(https?:|data:)/i.test(el.assetUrl)) continue;
        let rawName = '';
        try { rawName = decodeURIComponent(el.assetUrl.split('?')[0].split('/').pop() || ''); }
        catch { /* Malformed URL encoding is an unsafe asset reference. */ }
        const filename = path.basename(rawName);
        const assetPath = filename ? path.join(root, 'assets', filename) : '';
        let safeAsset = false;
        if (filename && filename === rawName && fs.existsSync(assetPath)) {
          try {
            const stat = fs.lstatSync(assetPath);
            const realAsset = fs.realpathSync(assetPath);
            safeAsset = stat.isFile() && !stat.isSymbolicLink() && insideRoot(realAsset);
          } catch { safeAsset = false; }
        }
        if (!safeAsset) add('error', `Missing or unsafe image asset: ${rawName || el.assetUrl}`, { slide_id: id, element_id: elementId || undefined });
      }
    }
  }
}

const errors = issues.filter((item) => item.severity === 'error').length;
const warnings = issues.filter((item) => item.severity === 'warning').length;
console.log(JSON.stringify({ project: root, slides: slideCount, valid: errors === 0, errors, warnings, issues }, null, 2));
process.exitCode = errors ? 1 : 0;
