import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function localProjectBridge(): Plugin {
  const root = path.resolve(process.cwd(), 'project');
  const clients = new Set<import('node:http').ServerResponse>();
  let watcher: fs.FSWatcher | undefined;
  let ownWriteUntil = 0;
  const ensure = () => {
    fs.mkdirSync(root, { recursive: true });
    const defaults: Record<string, unknown> = {
      'project.json': { name: 'Untitled presentation', version: 1, format: 'present-project' },
      'deck.json': { slides: [] },
      'theme.json': { name: 'Midnight Lime', background: '#141817', primary: '#c7f36b' },
      'symbols.json': { version: 1, symbols: [] }
    };
    for (const [file, value] of Object.entries(defaults)) {
      const target = path.join(root, file);
      if (!fs.existsSync(target)) fs.writeFileSync(target, JSON.stringify(value, null, 2));
    }
  };
  const sourcePath = (slideDir: string, name: string) => {
    if (!name || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(name) || path.basename(name) !== name || name.includes('\\') ||
      !['.tex', '.py', '.js', '.ts', '.html', '.svg', '.css', '.json', '.md', '.txt', '.r', '.sql', '.yaml'].includes(path.extname(name).toLowerCase())) {
      throw new Error('Source file must be a supported filename inside its slide directory');
    }
    const target = path.resolve(slideDir, name);
    if (!target.startsWith(path.resolve(slideDir) + path.sep)) throw new Error('Source file escapes its slide directory');
    return target;
  };
  const atomicWrite = (dest: string, contents: string) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const temp = `${dest}.${process.pid}.${randomUUID()}.tmp`;
    fs.writeFileSync(temp, contents);
    fs.renameSync(temp, dest);
  };
  const read = () => {
    ensure();
    const readJson = (name: string) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
    const deck = readJson('deck.json');
    const theme = readJson('theme.json');
    const project = readJson('project.json');
    const slides = (deck.slides || []).map((entry: any) => {
      const dir = path.resolve(root, entry.directory || `slides/${entry.id}`);
      if (!dir.startsWith(root + path.sep)) throw new Error('Invalid slide path');
      if (fs.existsSync(dir) && (!fs.lstatSync(dir).isDirectory() || !fs.realpathSync(dir).startsWith(fs.realpathSync(root) + path.sep))) {
        throw new Error('Slide directory must stay inside the project');
      }
      const metaPath = path.join(dir, 'slide.json');
      if (fs.existsSync(metaPath) && !fs.lstatSync(metaPath).isFile()) throw new Error('Slide metadata must be a regular project file');
      const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
      let source = meta.source || '';
      if (meta.sourceFile) {
        const codePath = sourcePath(dir, meta.sourceFile);
        if (!fs.existsSync(codePath) || !fs.lstatSync(codePath).isFile() || !fs.realpathSync(codePath).startsWith(fs.realpathSync(dir) + path.sep)) {
          throw new Error(`Missing or unsafe source file: ${meta.sourceFile}`);
        }
        source = fs.readFileSync(codePath, 'utf8');
      }
      return { ...meta, id: entry.id, elements: meta.elements || [], title: meta.title || entry.title || 'Untitled slide', type: meta.type || 'Content', background: meta.background || theme.background || '#141817', notes: meta.notes || '', source };
    });
    return { name: project.name || 'Untitled presentation', theme: { ...theme, displayFont: theme.displayFont || theme.fonts?.display || 'Space Grotesk', bodyFont: theme.bodyFont || theme.fonts?.body || 'DM Sans', surface: theme.surface || '#202824', text: theme.text || '#f4f4ed', muted: theme.muted || '#a0aaa0' }, slides };
  };
  const validate = (data: any) => {
    if (!data || typeof data !== 'object' || typeof data.name !== 'string' || !data.theme || typeof data.theme !== 'object' || Array.isArray(data.theme) || !Array.isArray(data.slides)) {
      throw new Error('Project must include a name, theme object, and slides array');
    }
    if (data.slides.length > 500) throw new Error('Projects may contain at most 500 slides');
    const slideIds = new Set<string>();
    for (const slide of data.slides) {
      if (!slide || typeof slide.id !== 'string' || !slide.id.trim() || typeof slide.title !== 'string' ||
        (slide.elements !== undefined && !Array.isArray(slide.elements))) {
        throw new Error('Each slide must include an id, title, and optional elements array');
      }
      if (slide.source !== undefined && typeof slide.source !== 'string') throw new Error(`Slide ${slide.id} source must be text`);
      if (slide.sourceFile !== undefined) {
        if (typeof slide.sourceFile !== 'string' || typeof slide.source !== 'string') throw new Error(`Slide ${slide.id} must include source text for its sourceFile`);
        sourcePath(path.join(root, 'slides', slide.id), slide.sourceFile);
      }
      if (slide.notes !== undefined && typeof slide.notes !== 'string') throw new Error(`Slide ${slide.id} notes must be text`);
      if (slide.sourceLanguage !== undefined && !['plaintext', 'latex', 'python', 'javascript', 'typescript', 'html', 'css', 'json', 'markdown', 'r', 'sql', 'yaml'].includes(slide.sourceLanguage)) {
        throw new Error(`Slide ${slide.id} has an unsupported source language`);
      }
      if (slide.renderedMedia !== undefined && (typeof slide.renderedMedia !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(slide.renderedMedia) || path.basename(slide.renderedMedia) !== slide.renderedMedia || slide.renderedMedia.includes('\\'))) {
        throw new Error(`Slide ${slide.id} renderedMedia must be a project asset filename`);
      }
      if (slideIds.has(slide.id)) throw new Error(`Duplicate slide id: ${slide.id}`);
      slideIds.add(slide.id);
      if ((slide.elements || []).length > 1000) throw new Error(`Slide ${slide.id} may contain at most 1000 legacy elements`);
      const elementIds = new Set<string>();
      for (const element of slide.elements || []) {
        if (!element || typeof element.id !== 'string' || !element.id.trim() || typeof element.type !== 'string' ||
          !['x', 'y', 'w', 'h'].every((key) => Number.isFinite(element[key]))) {
          throw new Error(`Slide ${slide.id} contains an invalid element`);
        }
        if (elementIds.has(element.id)) throw new Error(`Slide ${slide.id} has duplicate element id: ${element.id}`);
        elementIds.add(element.id);
      }
    }
  };
  const write = (data: any) => {
    ensure();
    ownWriteUntil = Date.now() + 700;
    const previousProject = JSON.parse(fs.readFileSync(path.join(root, 'project.json'), 'utf8'));
    const previousDeck = JSON.parse(fs.readFileSync(path.join(root, 'deck.json'), 'utf8'));
    const project = { ...previousProject, name: data.name };
    const theme = data.theme || {};
    const slides = data.slides || [];
    const existingDirectories = new Map((previousDeck.slides || []).map((entry: any) => [entry.id, entry.directory || `slides/${entry.id}`]));
    const reservedDirectories = new Set<string>(existingDirectories.values());
    const writtenDirectories = new Set<string>();
    const tmp = (file: string, value: unknown) => atomicWrite(path.join(root, file), JSON.stringify(value, null, 2));
    tmp('project.json', project);
    tmp('theme.json', theme);
    const oldSourcesToRemove: string[] = [];
    const deckEntries = slides.map((s: any, i: number) => {
      const slug = `${String(i + 1).padStart(2, '0')}-${String(s.title || 'slide').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 36) || 'slide'}`;
      let directory = existingDirectories.get(s.id) || `slides/${slug}`;
      if (!existingDirectories.has(s.id)) {
        let suffix = 2;
        while (reservedDirectories.has(directory) || fs.existsSync(path.join(root, directory))) directory = `slides/${slug}-${suffix++}`;
      }
      const dir = path.resolve(root, directory);
      if (!dir.startsWith(root + path.sep)) throw new Error(`Invalid slide directory for ${s.id}`);
      if (writtenDirectories.has(directory)) throw new Error(`Multiple slides use the same directory: ${directory}`);
      writtenDirectories.add(directory);
      if (fs.existsSync(dir) && (!fs.lstatSync(dir).isDirectory() || !fs.realpathSync(dir).startsWith(fs.realpathSync(root) + path.sep))) {
        throw new Error(`Slide directory must stay inside the project: ${directory}`);
      }
      fs.mkdirSync(dir, { recursive: true });
      const metaPath = path.join(dir, 'slide.json');
      const previousMeta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
      const persistedSlide = { ...s };
      if (s.sourceFile) {
        const codePath = sourcePath(dir, s.sourceFile);
        if (fs.existsSync(codePath) && !fs.lstatSync(codePath).isFile()) throw new Error(`Source path is not a regular file: ${s.sourceFile}`);
        if (fs.existsSync(codePath) && previousMeta.sourceFile !== s.sourceFile) throw new Error(`Source file already exists: ${s.sourceFile}`);
        atomicWrite(codePath, s.source);
        delete persistedSlide.source;
        if (previousMeta.sourceFile && previousMeta.sourceFile !== s.sourceFile) {
          oldSourcesToRemove.push(sourcePath(dir, previousMeta.sourceFile));
        }
      }
      tmp(`${directory}/slide.json`, persistedSlide);
      return { id: s.id, directory, title: s.title };
    });
    tmp('deck.json', { ...previousDeck, slides: deckEntries });
    for (const oldSource of oldSourcesToRemove) {
      if (fs.existsSync(oldSource) && fs.lstatSync(oldSource).isFile()) fs.unlinkSync(oldSource);
    }
  };
  return {
    name: 'present-local-project-bridge',
    configureServer(server) {
      ensure();
      server.middlewares.use('/api/project', (req, res) => {
        if (req.method === 'GET') {
          try { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(read())); }
          catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e) })); }
          return;
        }
        if (req.method === 'PUT') {
          let body = '';
          let bodySize = 0;
          let tooLarge = false;
          req.on('data', chunk => {
            if (tooLarge) return;
            bodySize += chunk.length;
            if (bodySize > 5 * 1024 * 1024) {
              tooLarge = true;
              res.statusCode = 413;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Project payload exceeds 5 MB' }));
              return;
            }
            body += chunk;
          });
          req.on('end', () => {
            if (tooLarge) return;
            try {
              const data = JSON.parse(body);
              validate(data);
              write(data);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true }));
            }
            catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: String(e) })); }
          });
          return;
        }
        res.statusCode = 405; res.end();
      });
      server.middlewares.use('/api/assets', (req, res) => {
        const assetRoot = path.join(root, 'assets');
        fs.mkdirSync(assetRoot, { recursive: true });
        const rawPath = decodeURIComponent((req.url || '/').split('?')[0]);
        if (req.method === 'GET' && (rawPath === '/' || rawPath === '')) {
          const files = fs.readdirSync(assetRoot).filter(name => fs.lstatSync(path.join(assetRoot, name)).isFile());
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(files.map(name => ({ name, url: `/api/assets/${encodeURIComponent(name)}` }))));
          return;
        }
        if (req.method === 'POST') {
          let body = '';
          req.on('data', chunk => { body += chunk; if (body.length > 30 * 1024 * 1024) req.destroy(); });
          req.on('end', () => {
            try {
              const payload = JSON.parse(body);
              const mime = String(payload.mime || '');
              if (!mime.startsWith('image/') || typeof payload.data !== 'string' || payload.data.length > 28 * 1024 * 1024) throw new Error('Only images up to 20 MB are supported');
              const original = path.basename(String(payload.name || 'image')).replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 90) || 'image';
              const ext = path.extname(original) || (mime.split('/')[1] === 'jpeg' ? '.jpg' : `.${mime.split('/')[1] || 'img'}`);
              const base = path.basename(original, path.extname(original)) || 'image';
              let filename = `${base}${ext}`, n = 1;
              while (fs.existsSync(path.join(assetRoot, filename))) filename = `${base}-${n++}${ext}`;
              const bytes = Buffer.from(payload.data, 'base64');
              if (bytes.length > 20 * 1024 * 1024) throw new Error('Image exceeds 20 MB');
              fs.writeFileSync(path.join(assetRoot, filename), bytes);
              ownWriteUntil = Date.now() + 700;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ name: filename, url: `/api/assets/${encodeURIComponent(filename)}` }));
            } catch (error) { res.statusCode = 400; res.end(JSON.stringify({ error: String(error) })); }
          });
          return;
        }
        if (req.method === 'GET' && rawPath !== '/' && rawPath !== '') {
          const filename = path.basename(rawPath);
          const target = path.join(assetRoot, filename);
          if (!fs.existsSync(target) || !fs.lstatSync(target).isFile()) { res.statusCode = 404; res.end('Not found'); return; }
          const ext = path.extname(filename).toLowerCase();
          const types: Record<string, string> = {
            '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
            '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif',
            '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mov': 'video/quicktime'
          };
          const stat = fs.statSync(target);
          const range = req.headers.range;
          res.setHeader('Content-Type', types[ext] || 'application/octet-stream');
          res.setHeader('Accept-Ranges', 'bytes');
          if (range) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(range);
            if (!match || (!match[1] && !match[2])) {
              res.statusCode = 416;
              res.setHeader('Content-Range', `bytes */${stat.size}`);
              res.end();
              return;
            }
            const suffixLength = Number(match[2]);
            const start = match[1] ? Number(match[1]) : Math.max(0, stat.size - suffixLength);
            const end = match[2] && match[1] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
            if (start >= stat.size || end < start || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
              res.statusCode = 416;
              res.setHeader('Content-Range', `bytes */${stat.size}`);
              res.end();
              return;
            }
            res.statusCode = 206;
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            res.setHeader('Content-Length', end - start + 1);
            fs.createReadStream(target, { start, end }).pipe(res);
            return;
          }
          res.setHeader('Content-Length', stat.size);
          fs.createReadStream(target).pipe(res);
          return;
        }
        res.statusCode = 405; res.end();
      });
      server.middlewares.use('/api/events', (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write('data: {"connected":true}\n\n');
        clients.add(res);
        res.on('close', () => clients.delete(res));
      });
      watcher = fs.watch(root, { recursive: true }, (event, filename) => {
        if (!filename || String(filename).endsWith('.tmp') || Date.now() < ownWriteUntil) return;
        for (const client of clients) client.write(`data: ${JSON.stringify({ external: true, file: String(filename) })}\n\n`);
      });
      server.httpServer?.once('close', () => watcher?.close());
    }
  };
}
export default defineConfig({ plugins: [react(), localProjectBridge()], server: { host: '127.0.0.1' } });
