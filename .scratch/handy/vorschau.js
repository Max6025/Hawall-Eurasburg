// Vorschau der Einrichtungsseiten OHNE Geraet: Die Dateien kommen aus dem Projekt, die Daten
// (/api/...) vom echten Panel -- aber nur lesend. Jeder schreibende Aufruf wird abgewiesen,
// damit ein Probeklick auf "Speichern" nichts an der Wand veraendert.
//
//   node .scratch/handy/vorschau.js [port] [panel]
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.argv[2]) || 8799;
const PANEL = process.argv[3] || '192.168.1.174:8788';
const WURZEL = path.join(__dirname, '..', '..', 'renderer');
const ARTEN = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = url.pathname;
  if (p.startsWith('/api/')) {
    if (req.method !== 'GET') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Vorschau: nur lesen' }));
    }
    const [host, port] = PANEL.split(':');
    const weiter = http.request({ host, port, path: req.url, method: 'GET', headers: { accept: req.headers.accept || '*/*' } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    weiter.on('error', () => { res.writeHead(502); res.end('{}'); });
    return weiter.end();
  }
  if (p === '/') { res.writeHead(302, { Location: '/setup/index.html' }); return res.end(); }
  if (p === '/live') p = '/dashboard.html';
  if (p === '/live-handy') p = '/live-handy.html';
  if (p.endsWith('/')) p += 'index.html';
  const datei = path.join(WURZEL, path.normalize(p));
  if (!datei.startsWith(WURZEL)) { res.writeHead(403); return res.end(); }
  fs.readFile(datei, (e, inhalt) => {
    if (e) { res.writeHead(404); return res.end('fehlt: ' + p); }
    res.writeHead(200, { 'Content-Type': ARTEN[path.extname(datei)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(inhalt);
  });
}).listen(PORT, '127.0.0.1', () => console.log('Vorschau auf http://127.0.0.1:' + PORT));
