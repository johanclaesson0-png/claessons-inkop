// Lokal utvecklingsserver: node dev-server.mjs  (familjekod: dev)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = path.dirname(new URL(import.meta.url).pathname);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) {
    const f = path.join(root, 'api', u.pathname.slice(5) + '.js');
    if (!fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
    const mod = await import(f);
    return mod.default(req, res);
  }
  let p = u.pathname === '/' ? '/index.html' : u.pathname;
  let f = p === '/parse.js' ? path.join(root, 'shared/parse.js') : path.join(root, 'public', p);
  if (!fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
