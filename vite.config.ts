import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { ensureProject, readProjectSnapshot, writeProjectSnapshot } from './engine/project-store.mjs';

function localProjectBridge(): Plugin {
  const root = path.resolve(process.cwd(), 'project');
  const clients = new Set<import('node:http').ServerResponse>();
  const ownWritePaths = new Map<string, number>();
  let watcher: fs.FSWatcher | undefined;
  const ensure = () => ensureProject(root);
  const read = () => readProjectSnapshot(root);
  const rememberOwnWrite = (relative: string) => ownWritePaths.set(relative.replace(/\\/g, '/'), Date.now() + 1500);
  return {
    name: 'present-local-project-bridge',
    configureServer(server) {
      ensure();
      server.middlewares.use('/api/project', (req, res) => {
        if (req.method === 'GET') {
          try {
            const snapshot = read();
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('ETag', '"' + snapshot._revision + '"');
            res.end(JSON.stringify(snapshot));
          } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e) })); }
          return;
        }
        if (req.method === 'PUT') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
            if (body.length > 10 * 1024 * 1024) req.destroy();
          });
          req.on('end', () => {
            try {
              const data = JSON.parse(body);
              const rawIfMatch = req.headers['if-match'];
              const ifMatchValue = typeof rawIfMatch === 'string' ? rawIfMatch.trim() : '';
              const expectedRevision = ifMatchValue.startsWith('W/') ? ifMatchValue.slice(2).replaceAll('"', '') : ifMatchValue.replaceAll('"', '');
              const result = writeProjectSnapshot(root, data, { expectedRevision });
              for (const relative of ['project.json', 'theme.json', 'deck.json']) rememberOwnWrite(relative);
              const persistedDeck = JSON.parse(fs.readFileSync(path.join(root, 'deck.json'), 'utf8'));
              for (const entry of persistedDeck.slides || []) rememberOwnWrite(entry.directory + '/slide.json');
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('ETag', '"' + result.revision + '"');
              res.end(JSON.stringify({ ok: true, _revision: result.revision, slides: result.slideCount, preservedDirectories: result.preservedDirectories, conflictProtection: Boolean(expectedRevision) }));
            } catch (e: any) {
              const conflict = e?.code === 'PROJECT_CONFLICT';
              res.statusCode = conflict ? 409 : 400;
              res.setHeader('Content-Type', 'application/json');
              if (conflict && e.currentRevision) res.setHeader('ETag', '"' + e.currentRevision + '"');
              res.end(JSON.stringify({ error: String(e?.message || e), conflict, _revision: e?.currentRevision }));
            }
          });
          return;
        }
        res.statusCode = 405; res.end();
      });
      server.middlewares.use('/api/assets', (req, res) => {
        const assetRoot = path.join(root, 'assets');
        try {
          fs.mkdirSync(assetRoot, { recursive: true });
          const assetRootStat = fs.lstatSync(assetRoot);
          const realRoot = fs.realpathSync(root);
          const realAssetRoot = fs.realpathSync(assetRoot);
          const relativeAssetRoot = path.relative(realRoot, realAssetRoot);
          if (!assetRootStat.isDirectory() || assetRootStat.isSymbolicLink() || !relativeAssetRoot || relativeAssetRoot === '..' || relativeAssetRoot.startsWith('..' + path.sep) || path.isAbsolute(relativeAssetRoot)) {
            throw new Error('Asset directory must be a real directory inside the project');
          }
        } catch (error) { res.statusCode = 400; res.end(JSON.stringify({ error: String(error) })); return; }
        let rawPath: string;
        try { rawPath = decodeURIComponent((req.url || '/').split('?')[0]); }
        catch { res.statusCode = 400; res.end('Invalid asset path'); return; }
        if (req.method === 'GET' && (rawPath === '/' || rawPath === '')) {
          const files = fs.readdirSync(assetRoot).filter(name => {
            try { return fs.lstatSync(path.join(assetRoot, name)).isFile(); }
            catch { return false; }
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(files.map(name => ({ name, url: '/api/assets/' + encodeURIComponent(name) }))));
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
              const ext = path.extname(original) || (mime.split('/')[1] === 'jpeg' ? '.jpg' : '.' + (mime.split('/')[1] || 'img'));
              const base = path.basename(original, path.extname(original)) || 'image';
              let filename = base + ext, n = 1;
              while (fs.existsSync(path.join(assetRoot, filename))) filename = base + '-' + n++ + ext;
              const bytes = Buffer.from(payload.data, 'base64');
              if (bytes.length > 20 * 1024 * 1024) throw new Error('Image exceeds 20 MB');
              fs.writeFileSync(path.join(assetRoot, filename), bytes, { flag: 'wx' });
              rememberOwnWrite('assets/' + filename);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ name: filename, url: '/api/assets/' + encodeURIComponent(filename) }));
            } catch (error) { res.statusCode = 400; res.end(JSON.stringify({ error: String(error) })); }
          });
          return;
        }
        if (req.method === 'GET' && rawPath !== '/' && rawPath !== '') {
          const filename = path.basename(rawPath);
          const target = path.join(assetRoot, filename);
          try {
            const stat = fs.lstatSync(target);
            if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Not a regular asset file');
          } catch { res.statusCode = 404; res.end('Not found'); return; }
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
        if (!filename) return;
        const relative = String(filename).replace(/\\/g, '/');
        if (relative.endsWith('.tmp') || relative.endsWith('.restore')) return;
        const ownUntil = ownWritePaths.get(relative);
        if (ownUntil && Date.now() < ownUntil) return;
        if (ownUntil) ownWritePaths.delete(relative);
        for (const client of clients) client.write('data: ' + JSON.stringify({ external: true, file: relative, event }) + '\n\n');
      });
      server.httpServer?.once('close', () => watcher?.close());
    }
  };
}
export default defineConfig({ plugins: [react(), localProjectBridge()], server: { host: '127.0.0.1' } });
