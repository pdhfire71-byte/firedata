// 개발용 미리보기. 공개 환경(GitHub Pages)처럼 public 폴더의 파일만 보여준다.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { ROOT } from './config.js';

const PUBLIC = path.join(ROOT, 'public'), BASE = '/firedata/';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };
http.createServer(async (req, res) => {
  const send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' }); res.end(body); };
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return send(400, 'Bad request'); }
  if (p === '/') { res.writeHead(302, { Location: BASE }); return res.end(); }
  const file = path.join(PUBLIC, p.startsWith(BASE) ? p.slice(BASE.length) || 'index.html' : '\0');
  if (file.includes('\0') || !file.startsWith(PUBLIC + path.sep)) return send(404, 'Not found');
  try { send(200, await readFile(file), TYPES[path.extname(file)]); } catch { send(404, 'Not found'); }
}).listen(5173, '127.0.0.1', () => console.log(`http://localhost:5173${BASE}`));
