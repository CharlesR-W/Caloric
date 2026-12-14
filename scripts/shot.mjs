// Screenshot a page of the game in headless Chromium, serving the repo in-process.
//   node scripts/shot.mjs <path[?query]> <out.png> [--w 1440] [--h 900] [--wait ms] [--js 'code run in page before the shot']
// Prints console errors and page errors; exit code 1 if there were any.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = normalize(join(fileURLToPath(import.meta.url), '..', '..'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

export async function serve() {
  const server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = normalize(join(root, p));
      if (!file.startsWith(root)) throw new Error('outside');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

export async function open(path, { w = 1440, h = 900 } = {}) {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', headless: true });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  await page.goto(base + '/' + path.replace(/^\//, ''));
  return { page, errors, base, close: async () => { await browser.close(); server.close(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [path, out, ...rest] = process.argv.slice(2);
  const opt = { w: 1440, h: 900, wait: 500, js: null };
  for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];
  const s = await open(path, { w: +opt.w, h: +opt.h });
  if (opt.js) await s.page.evaluate(opt.js);
  await s.page.waitForTimeout(+opt.wait);
  await s.page.screenshot({ path: out });
  for (const e of s.errors) console.error('PAGE ERROR:', e);
  await s.close();
  process.exit(s.errors.length ? 1 : 0);
}
