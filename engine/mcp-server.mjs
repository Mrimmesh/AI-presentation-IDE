#!/usr/bin/env node
/** Present Studio MCP bridge. Read-only project inspection for external coding agents. */
import fs from 'node:fs';
import path from 'node:path';
import { readAgentProject } from './project-store.mjs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const projectRoot = path.resolve(process.env.PRESENT_PROJECT_DIR || './project');
const readProject = () => readAgentProject(projectRoot);
const textResult = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
const tools = [
  { name: 'inspect_deck', description: 'Read the project manifest and ordered slide outline.', inputSchema: { type: 'object', properties: {} } },
  { name: 'inspect_slide', description: 'Read one slide by id, including its editable elements and speaker notes.', inputSchema: { type: 'object', properties: { slide_id: { type: 'string', description: 'Stable slide id from inspect_deck.' } }, required: ['slide_id'] } },
  { name: 'get_theme_tokens', description: 'Read the active project theme tokens and typography.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_symbols_dag', description: 'Read the shared symbol/component registry.', inputSchema: { type: 'object', properties: {} } },
  { name: 'validate_deck', description: 'Check slide ids, element ids, geometry bounds, missing content, and referenced image assets.', inputSchema: { type: 'object', properties: {} } }
];
const server = new Server({ name: 'present-studio', version: '0.3.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  try {
    const p = readProject();
    if (name === 'inspect_deck') return textResult({ project: p.manifest, slide_count: p.slides.length, slides: p.slides.map((s, index) => ({ index, id: s.id, title: s.title, type: s.type, element_count: (s.elements || []).length })) });
    if (name === 'inspect_slide') {
      const slide = p.slides.find((s) => s.id === args.slide_id);
      if (!slide) return textResult({ error: 'Unknown slide id: ' + args.slide_id });
      return textResult(slide);
    }
    if (name === 'get_theme_tokens') return textResult(p.theme);
    if (name === 'get_symbols_dag') return textResult(p.symbols);
    if (name === 'validate_deck') {
      const issues = [], slideIds = new Set();
      for (const slide of p.slides) {
        if (slideIds.has(slide.id)) issues.push({ severity: 'error', slide_id: slide.id, message: 'Duplicate slide id' });
        slideIds.add(slide.id);
        if (!slide.title?.trim()) issues.push({ severity: 'error', slide_id: slide.id, message: 'Slide title is empty' });
        const elementIds = new Set();
        for (const el of slide.elements || []) {
          if (elementIds.has(el.id)) issues.push({ severity: 'error', slide_id: slide.id, element_id: el.id, message: 'Duplicate element id' });
          elementIds.add(el.id);
          for (const key of ['x', 'y', 'w', 'h']) if (!Number.isFinite(el[key])) issues.push({ severity: 'error', slide_id: slide.id, element_id: el.id, message: 'Invalid ' + key + ' geometry' });
          if (Number.isFinite(el.x) && Number.isFinite(el.y) && Number.isFinite(el.w) && Number.isFinite(el.h) && (el.x < 0 || el.y < 0 || el.w <= 0 || el.h <= 0 || el.x + el.w > 100 || el.y + el.h > 100)) issues.push({ severity: 'warning', slide_id: slide.id, element_id: el.id, message: 'Element extends beyond slide bounds' });
          if (el.type === 'image' && el.assetUrl) {
            let filename = '';
            try { filename = path.basename(decodeURIComponent(el.assetUrl.split('?')[0].split('/').pop() || '')); }
            catch { filename = ''; }
            const assetPath = filename ? path.join(projectRoot, 'assets', filename) : '';
            let safeAsset = false;
            try {
              const assetRoot = path.join(projectRoot, 'assets');
              const assetRootStat = fs.lstatSync(assetRoot);
              const realRoot = fs.realpathSync(projectRoot);
              const realAssetRoot = fs.realpathSync(assetRoot);
              const relativeRoot = path.relative(realRoot, realAssetRoot);
              const stat = assetPath ? fs.lstatSync(assetPath) : null;
              const realAsset = stat ? fs.realpathSync(assetPath) : '';
              const relative = realAsset ? path.relative(realRoot, realAsset) : '';
              const safeRoot = assetRootStat.isDirectory() && !assetRootStat.isSymbolicLink() && relativeRoot && relativeRoot !== '..' && !relativeRoot.startsWith('..' + path.sep) && !path.isAbsolute(relativeRoot);
              safeAsset = Boolean(safeRoot && stat?.isFile() && !stat.isSymbolicLink() && relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
            } catch { safeAsset = false; }
            if (!safeAsset) issues.push({ severity: 'error', slide_id: slide.id, element_id: el.id, message: 'Missing or unsafe image asset: ' + (filename || el.assetUrl) });
          }
          if (['title', 'body', 'subtitle', 'equation'].includes(el.type) && !el.text?.trim()) issues.push({ severity: 'warning', slide_id: slide.id, element_id: el.id, message: 'Text element is empty' });
        }
      }
      return textResult({ valid: !issues.some((i) => i.severity === 'error'), slide_count: p.slides.length, issue_count: issues.length, issues });
    }
    return textResult({ error: 'Unknown tool: ' + name });
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: 'Present project error: ' + error.message }] };
  }
});
const transport = new StdioServerTransport();
await server.connect(transport);
