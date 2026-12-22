import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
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
  const read = () => {
    ensure();
    const readJson = (name: string) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
    const deck = readJson('deck.json');
    const theme = readJson('theme.json');
    const project = readJson('project.json');
    const slides = (deck.slides || []).map((entry: any) => {
      const dir = path.resolve(root, entry.directory || `slides/${entry.id}`);
      if (!dir.startsWith(root + path.sep)) throw new Error('Invalid slide path');
      const metaPath = path.join(dir, 'slide.json');
      const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
      return { ...meta, id: entry.id, elements: meta.elements || [], title: meta.title || entry.title || 'Untitled slide', type: meta.type || 'Content', background: meta.background || theme.background || '#141817', notes: meta.notes || '', source: meta.source || '' };
    });
    return { name: project.name || 'Untitled presentation', theme: { ...theme, displayFont: theme.displayFont || theme.fonts?.display || 'Space Grotesk', bodyFont: theme.bodyFont || theme.fonts?.body || 'DM Sans', surface: theme.surface || '#202824', text: theme.text || '#f4f4ed', muted: theme.muted || '#a0aaa0' }, slides };
  };
  const write = (data: any) => {
    ensure();
    ownWriteUntil = Date.now() + 700;
    const project = { name: data.name || 'Untitled presentation', version: 1, format: 'present-project' };
    const theme = data.theme || {};
    const slides = data.slides || [];
    const tmp = (file: string, value: unknown) => {
      const dest = path.join(root, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const temp = dest + '.tmp';
      fs.writeFileSync(temp, JSON.stringify(value, null, 2));
      fs.renameSync(temp, dest);
    };
    tmp('project.json', project);
    tmp('theme.json', theme);
    const deckEntries = slides.map((s: any, i: number) => {
      const slug = `${String(i + 1).padStart(2, '0')}-${String(s.title || 'slide').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 36) || 'slide'}`;
      const directory = `slides/${slug}`;
      const dir = path.join(root, directory);
      fs.mkdirSync(dir, { recursive: true });
      tmp(`${directory}/slide.json`, s);
      return { id: s.id, directory, title: s.title };
    });
    tmp('deck.json', { slides: deckEntries });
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
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try { write(JSON.parse(body)); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true })); }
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
          const files = fs.readdirSync(assetRoot).filter(name => fs.statSync(path.join(assetRoot, name)).isFile());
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
          if (!fs.existsSync(target) || !fs.statSync(target).isFile()) { res.statusCode = 404; res.end('Not found'); return; }
          const ext = path.extname(filename).toLowerCase();
          const types: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif' };
          res.setHeader('Content-Type', types[ext] || 'application/octet-stream');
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
