import http from 'node:http';
import { createHash } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
};
export const STATIC_TYPES = Object.freeze(types);
/** Serves a user-selected static fixture only. No arbitrary destinations or proxy. */
export async function serveFixture(root, entry) {
  const realRoot = await fs.realpath(root);
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      const p =
        decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '') ||
        entry;
      if (p.split('/').some((part) => part.startsWith('.') || part.includes('\\'))) {
        res.writeHead(404);
        res.end();
        return;
      }
      const absolute = await fs.realpath(path.join(realRoot, p));
      if (!absolute.startsWith(realRoot + path.sep) || !types[path.extname(absolute)]) {
        res.writeHead(404);
        res.end();
        return;
      }
      const s = await fs.stat(absolute);
      if (!s.isFile() || s.size > 12 * 1024 * 1024) {
        res.writeHead(404);
        res.end();
        return;
      }
      const bytes = await fs.readFile(absolute);
      res.writeHead(200, {
        'X-RealityCheck-Content': createHash('sha256').update(bytes).digest('hex'),
        'Content-Type': types[path.extname(absolute)],
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; worker-src 'none'",
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
  server.requestTimeout = 5000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    origin: 'http://127.0.0.1:' + port,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
