// Phone access: sign-in (PIN + session cookie), guess limiting, install manifest, and the addresses to type on the phone.
// Used only by the second listener that serves the phone. The desktop window talks to 127.0.0.1 and never needs this.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { root, readJson } from './data.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataPath = (...p) => path.join(root, 'data', ...p);
const PIN_FILE = () => dataPath('dashboard-phone-pin.txt');
const SESSIONS_FILE = () => dataPath('dashboard-sessions.json');
const SESSION_DAYS = 30;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function getPin() {
  try { const p = fs.readFileSync(PIN_FILE(), 'utf8').trim(); if (/^\d{6,12}$/.test(p)) return p; } catch { /* make a new one */ }
  return regeneratePin();
}
export function regeneratePin() {
  const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  fs.mkdirSync(dataPath(), { recursive: true }); fs.writeFileSync(PIN_FILE(), pin);
  fs.writeFileSync(SESSIONS_FILE(), JSON.stringify({ sessions: [] })); // a new PIN signs every phone out
  return pin;
}
const loadSessions = () => (readJson(SESSIONS_FILE(), { sessions: [] }).sessions || []).filter((s) => s.exp > Date.now());
const saveSessions = (list) => { try { fs.mkdirSync(dataPath(), { recursive: true }); fs.writeFileSync(SESSIONS_FILE(), JSON.stringify({ sessions: list })); } catch { /* ignore */ } };
function cookieOf(req, name) { const m = (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === name); return m ? m[1] : ''; }
export function isSignedIn(req) { const t = cookieOf(req, 'jobsess'); return !!t && loadSessions().some((s) => s.h === sha(t)); }

// guess limiting: 5 wrong PINs per address per 10 minutes, 25 in total per 10 minutes
const fails = new Map(); let globalFails = []; const WINDOW = 10 * 60_000;
function blocked(ip) { const now = Date.now(); globalFails = globalFails.filter((t) => now - t < WINDOW); const f = (fails.get(ip) || []).filter((t) => now - t < WINDOW); fails.set(ip, f); return f.length >= 5 || globalFails.length >= 25; }
function noteFail(ip) { const now = Date.now(); (fails.get(ip) || fails.set(ip, []).get(ip)).push(now); globalFails.push(now); }

export function networkUrls(port) {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) {
    if (i.family !== 'IPv4' || i.internal) continue;
    const [a, b] = i.address.split('.').map(Number);
    const virtual = /vethernet|wsl|docker|virtual|vmware|vbox|hyper-v|loopback/i.test(i.mac === '00:00:00:00:00:00' ? 'loopback' : '') || false;
    const kind = (a === 100 && b >= 64 && b <= 127) ? 'Tailscale (works anywhere, encrypted)'
      : (a === 192 && b === 168) || a === 10 ? 'Same Wi-Fi at home'
      : (a === 172 && b >= 16 && b <= 31) ? 'Virtual adapter (WSL/Docker), not for your phone'
      : 'Other network';
    out.push({ kind, url: `http://${i.address}:${port}/`, virtual: virtual || kind.startsWith('Virtual') });
  }
  const rank = (x) => (x.kind.startsWith('Tailscale') ? 0 : x.kind.startsWith('Same') ? 1 : x.kind.startsWith('Other') ? 2 : 3);
  return out.sort((x, y) => rank(x) - rank(y)).map(({ kind, url }) => ({ kind, url }));
}

const LOGIN = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0f1318">
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><title>My Job Search</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f1318;color:#e9eef5;font:16px -apple-system,Segoe UI,Roboto,sans-serif}
.c{width:min(380px,92vw);background:#171d25;border:1px solid #2a3441;border-radius:18px;padding:28px;text-align:center}img{width:72px;height:72px;border-radius:16px}h1{font-size:22px;margin:12px 0 4px}p{color:#9aa7b8;margin:0 0 18px}
input{width:100%;font:inherit;font-size:24px;letter-spacing:.3em;text-align:center;padding:14px;border-radius:12px;border:1px solid #3a4658;background:#1d2530;color:#e9eef5}
button{width:100%;margin-top:14px;font:inherit;font-weight:700;font-size:17px;padding:14px;border:0;border-radius:12px;background:#4da3ff;color:#04101d;cursor:pointer}.e{color:#ef6a6a;min-height:22px;margin-top:10px;font-size:14px}</style></head>
<body><div class="c"><img src="/apple-touch-icon.png" alt=""><h1>My Job Search</h1><p>Enter the PIN shown in the app on your PC.</p>
<form id="f"><input id="p" type="password" inputmode="numeric" autocomplete="current-password" autofocus placeholder="PIN"><button>Unlock</button><div class="e" id="e"></div></form></div>
<script>document.getElementById('f').addEventListener('submit',async e=>{e.preventDefault();const r=await fetch('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:document.getElementById('p').value})});const j=await r.json().catch(()=>({}));if(j.ok)location.reload();else document.getElementById('e').textContent=j.error||'Wrong PIN';});</script></body></html>`;

const ASSETS = { '/icon-192.png': 'icon-192.png', '/icon-512.png': 'icon-512.png', '/apple-touch-icon.png': 'apple-touch-icon.png' };
const MANIFEST = { name: 'My Job Search', short_name: 'Job Search', start_url: '/', display: 'standalone', background_color: '#0f1318', theme_color: '#0f1318',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] };

// Returns true when the request has been fully answered here. False means: signed in, carry on.
export async function gate(req, res, u, readBody) {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Cache-Control', 'no-store');
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); return true; };
  if (req.method === 'GET' && u.pathname === '/manifest.webmanifest') { res.writeHead(200, { 'Content-Type': 'application/manifest+json' }); res.end(JSON.stringify(MANIFEST)); return true; }
  if (req.method === 'GET' && ASSETS[u.pathname]) { const f = path.join(here, ASSETS[u.pathname]); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return true; } res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }); fs.createReadStream(f).pipe(res); return true; }
  if (req.method === 'POST' && u.pathname === '/login') {
    const ip = req.socket.remoteAddress || '?';
    if (blocked(ip)) return json(429, { ok: false, error: 'Too many wrong tries. Wait 10 minutes.' });
    let pin = ''; try { pin = String((await readBody(req)).pin || ''); } catch { /* bad body */ }
    const want = getPin(); const a = Buffer.from(sha(pin)), b = Buffer.from(sha(want));
    if (!crypto.timingSafeEqual(a, b)) { noteFail(ip); console.warn(`[phone] wrong PIN from ${ip}`); return json(401, { ok: false, error: 'Wrong PIN' }); }
    const token = crypto.randomBytes(24).toString('hex'); const list = loadSessions(); list.push({ h: sha(token), exp: Date.now() + SESSION_DAYS * 864e5 }); saveSessions(list.slice(-10));
    res.setHeader('Set-Cookie', `jobsess=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86400}`);
    console.log(`[phone] signed in from ${ip}`); return json(200, { ok: true });
  }
  if (!isSignedIn(req)) {
    if (req.method === 'GET' && u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(LOGIN); return true; }
    return json(401, { ok: false, error: 'Please sign in' });
  }
  if (req.method === 'GET' && u.pathname === '/JobSearch.apk') { // signed-in only: APK embeds the PC's Tailscale URL
    const f = path.join(here, 'android', 'dist', 'JobSearch.apk'); if (!fs.existsSync(f)) { res.writeHead(404); res.end('Not built yet'); return true; }
    res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': 'attachment; filename="JobSearch.apk"', 'Content-Length': fs.statSync(f).size });
    fs.createReadStream(f).pipe(res); return true;
  }
  // signed in, but some things only make sense on the PC itself
  if (u.pathname === '/api/open' || u.pathname === '/api/pick-folder' || u.pathname.startsWith('/api/phone')) return json(403, { ok: false, error: 'This only works on the PC.' });
  return false;
}
