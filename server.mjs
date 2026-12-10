import http from 'node:http';
import { readFile, access } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = process.cwd();
const basePort = Number(process.env.PORT || 8080);
let port = basePort;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb':  'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin':  'application/octet-stream',
  '.wasm': 'application/wasm',
  '.ktx2': 'image/ktx2',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.woff2':'font/woff2',
};

const ok = async (p) => { try { await access(p); return true; } catch { return false; } };

const server = http.createServer(async (req, res) => {
  try {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/') urlPath = '/index.html';

    let filePath = normalize(join(root, urlPath));
    if (!filePath.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return; }

    // /assets/X  →  also try  ./X  (assets folder alias)
    if (!(await ok(filePath)) && urlPath.startsWith('/assets/')) {
      const alt = normalize(join(root, urlPath.slice('/assets'.length)));
      if (alt.startsWith(root) && await ok(alt)) filePath = alt;
    }

    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
});

function listen() { server.listen(port); }
server.on('listening', () => console.log(`APEX DRIVE → http://localhost:${port}`));
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && port < basePort + 10) {
    port += 1; setTimeout(listen, 50); return;
  }
  console.error(err.message); process.exit(1);
});
listen();
