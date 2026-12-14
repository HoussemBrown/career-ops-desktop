#!/usr/bin/env node
// Tailored portfolio PDF (image-led editorial layout).
//   node my-dashboard/portfolio.mjs --payload payload.json --out output/applications/NNN-company/portfolio.pdf [--html-only]
// payload: { "company": "...", "role": "...", "headline": "optional", "projects": [ { "id": "spectra", "whyRelevant": "one sentence", "images": ["optional library paths"] } ] }
// Facts come ONLY from data/portfolio-projects.json (verified library) and config/profile.yml.
// The AI chooses which projects to show and writes the "why relevant" line; it cannot add projects or facts.
// A library project may carry `captions` { "<image path>": "text" }: images with captions are laid out as a story
// (blank product -> UV gradient -> final design) with numbered steps and arrows.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, repo, yaml, readJson } from './data.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const die = (m) => { console.error('portfolio: ' + m); process.exit(1); };

const payloadFile = opt('--payload'); const out = opt('--out');
if (!payloadFile || !out) die('usage: --payload <json> --out <pdf>');
const payload = readJson(path.resolve(payloadFile), null) || die('cannot read payload ' + payloadFile);
const lib = readJson(path.join(root, 'data', 'portfolio-projects.json'), null) || die('data/portfolio-projects.json is missing');
const profile = (() => { try { return yaml.load(fs.readFileSync(path.join(root, 'config', 'profile.yml'), 'utf8')) || {}; } catch { return {}; } })();
const cand = profile.candidate || {};

// Optional link routing by project `platform` tag. Can be customized in data/portfolio-projects.json via `platformRoutes` / `platformLabels`.
const PROFILE = lib.profileLinks || {};
const ROUTE = { design: ['behance', 'artstation', 'dribbble'], '3d': ['behance', 'artstation'], ai: ['youtube', 'linkedin', 'github'], code: ['github', 'website'], ...(lib.platformRoutes || {}) };
const NAMES = { behance: 'Behance', artstation: 'ArtStation', dribbble: 'Dribbble', youtube: 'YouTube', linkedin: 'LinkedIn', github: 'GitHub', website: 'Website', ...(lib.platformNames || {}) };
const GROUP_LABEL = { design: 'Design work', '3d': '3D and design', ai: 'AI work', code: 'Engineering', ...(lib.platformLabels || {}) };
const routeLinks = (platform) => (ROUTE[platform] || []).filter((k) => PROFILE[k]).map((k) => ({ label: NAMES[k], url: PROFILE[k] }));
const picks = Array.isArray(payload.projects) ? payload.projects : [];
if (picks.length < 1 || picks.length > 5) die('choose between 1 and 5 projects');
const byId = new Map(lib.projects.map((p) => [p.id, p]));
const chosen = picks.map((p) => {
  const proj = byId.get(p.id) || die(`unknown project id "${p.id}". Allowed: ${[...byId.keys()].join(', ')}`);
  const why = String(p.whyRelevant || '').trim();
  if (!why) die(`project "${p.id}" needs a whyRelevant sentence`);
  if (why.length > 300) die(`whyRelevant for "${p.id}" is ${why.length} chars; keep it under 300`);
  const chosenImgs = Array.isArray(p.images) && p.images.length ? p.images.map(String) : null; // an empty list means "use the project's own images"
  const lnk = Array.isArray(p.links) ? p.links.map(String).filter((u) => /^https?:\/\//i.test(u)).slice(0, 5) : null;
  const own = (lnk ?? proj.links ?? []).map((u) => ({ label: u, url: u }));
  const routed = routeLinks(proj.platform).filter((r) => !own.some((o) => o.url === r.url));
  return { proj: { ...proj, images: (chosenImgs ?? proj.images ?? []).slice(0, 12), links: [...own, ...routed] }, why };
});
const extraLinks = (Array.isArray(payload.links) ? payload.links : []).map((l) => (typeof l === 'string' ? { label: l, url: l } : l)).filter((l) => l && /^https?:\/\//i.test(l.url || '')).slice(0, 12);
if (!payload.company || !payload.role) die('payload needs company and role');

// ---------- images ----------
const imgCache = new Map();
function imageSrc(rel) {
  if (imgCache.has(rel)) return imgCache.get(rel);
  let v = '';
  try {
    const abs = path.resolve(root, rel);
    if (abs.startsWith(path.resolve(root) + path.sep) && fs.existsSync(abs)) {
      const ext = path.extname(abs).slice(1).toLowerCase().replace('jpg', 'jpeg');
      if (['png', 'jpeg', 'webp', 'gif'].includes(ext)) v = `data:image/${ext};base64,${fs.readFileSync(abs).toString('base64')}`;
    }
  } catch { /* skip unreadable image */ }
  imgCache.set(rel, v); return v;
}
// keep only images that exist, with their caption (if the library has one)
function aspectOf(rel) {
  try {
    const b = fs.readFileSync(path.resolve(root, rel));
    if (b[0] === 0x89 && b[1] === 0x50) return b.readUInt32BE(16) / b.readUInt32BE(20);
    if (b[0] === 0xff && b[1] === 0xd8) { let i = 2; while (i < b.length - 9) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return b.readUInt16BE(i + 7) / b.readUInt16BE(i + 5); i += 2 + b.readUInt16BE(i + 2); } }
  } catch { /* unknown shape */ }
  return 1;
}
for (const c of chosen) c.items = c.proj.images.map((rel) => ({ rel, src: imageSrc(rel), cap: (c.proj.captions || {})[rel] || '', ar: aspectOf(rel) })).filter((i) => i.src);

// how many figures per row for N images
function rowSizes(n, story) {
  if (n <= 0) return [];
  if (!story) return [n];
  const rows = []; let left = n;
  while (left > 0) { if (left === 4) { rows.push(2, 2); break; } const k = left >= 3 ? 3 : left; rows.push(k); left -= k; }
  return rows;
}
function figure(i, n, step) {
  return `<figure>${step ? `<span class="step">${step}</span>` : ''}<img src="${i.src}">${i.cap ? `<figcaption>${esc(i.cap)}</figcaption>` : ''}</figure>`;
}
function gallery(items) {
  const n = items.length; if (!n) return '';
  const storyMode = n >= 3 && items.filter((i) => i.cap).length >= n * 0.8;
  if (storyMode) {
    const sizes = rowSizes(n, true); let k = 0; const nRows = sizes.length;
    const h = sizes.map((s) => (s === 3 ? (nRows >= 4 ? 36 : nRows === 3 ? 48 : 54) : (nRows >= 3 ? 52 : 70)));
    // when every row is a "blank / UV / final" triplet the step badge repeats 1-2-3; otherwise it counts through the story
    const triplets = n % 3 === 0 && new Set(items.map((i) => i.cap)).size <= 3;
    return sizes.map((s, r) => `<div class="row story" style="--n:${s};--h:${h[r]}mm">${items.slice(k, k += s).map((it, j) => figure(it, n, triplets ? j + 1 : k - s + j + 1)).join('')}</div>`).join('');
  }
  const W = 178; // usable width in mm
  const wide = items.every((i) => i.ar >= 1.45);
  if (n === 1) return `<div class="row" style="--n:1;--h:${Math.min(150, Math.round(W / items[0].ar))}mm">${figure(items[0], n)}</div>`;
  if (wide) return items.map((i) => `<div class="row" style="--n:1;--h:${Math.min(n > 2 ? 52 : 80, Math.round(W / i.ar))}mm">${figure(i, n)}</div>`).join('');
  const sizes = n === 2 ? [2] : n === 3 ? [3] : rowSizes(n, true); let k = 0; const nRows = sizes.length;
  return sizes.map((s) => `<div class="row" style="--n:${s};--h:${s === 3 ? (nRows >= 4 ? 40 : 54) : (nRows >= 3 ? 58 : 76)}mm">${items.slice(k, k += s).map((i) => figure(i, n)).join('')}</div>`).join('');
}
// ---------- cover collage: the "final" image of up to 3 projects ----------
const finals = chosen.map((c) => c.items.find((i) => /final|after|applied/i.test(i.cap)) || c.items[c.items.length - 1] || c.items[0]).filter(Boolean);
const cover = [...new Map(finals.map((f) => [f.rel, f])).values()].slice(0, 3);
const spots = [
  'top:4mm;left:24mm;width:64mm;height:78mm;--r:-5deg', 'top:80mm;left:2mm;width:62mm;height:76mm;--r:3.5deg', 'top:152mm;left:26mm;width:64mm;height:78mm;--r:-2.5deg',
];

const groups = [...new Set(chosen.map(({ proj }) => proj.platform).filter((g) => ROUTE[g]))];
const coverLinks = groups.map((g) => `${GROUP_LABEL[g]}: ` + routeLinks(g).map((l) => `${l.label} ${l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}`).join('  \u00B7  ')).filter((s) => !s.endsWith(': '));
const contact = [cand.email, cand.location, cand.linkedin].filter(Boolean);
const fullName = String(cand.full_name || 'Candidate').trim(); const nameParts = fullName.split(/\s+/);
const lastWord = nameParts.pop(); const firstWords = nameParts.join(' ');
const pageCount = chosen.length + 1 + ((extraLinks.length || groups.length) ? 1 : 0);
const pg = (n) => String(n).padStart(2, '0');
const headline = payload.headline || profile.narrative?.headline || '';

const css = `
@page{size:A4;margin:0}
*{box-sizing:border-box}
:root{--ink:#0b1020;--paper:#fbfaf7;--mut:#5b6478;--blue:#3b82f6;--violet:#8b5cf6;--pink:#ec4899;--amber:#f59e0b;--grad:linear-gradient(120deg,#3b82f6,#8b5cf6 55%,#ec4899)}
html,body{margin:0}
body{font-family:"Bahnschrift","Segoe UI Variable Display","Segoe UI",Arial,sans-serif;color:var(--ink);font-size:10.5pt;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{position:relative;width:210mm;height:297mm;overflow:hidden;page-break-after:always;background:var(--paper)}
.page:last-child{page-break-after:auto}
/* cover */
.cover{background:#080b16;color:#fff}
.cover .glow{position:absolute;inset:0;background:radial-gradient(75mm 75mm at 82% 14%,rgba(139,92,246,.55),transparent 70%),radial-gradient(90mm 90mm at 8% 78%,rgba(59,130,246,.45),transparent 70%),radial-gradient(70mm 70mm at 92% 88%,rgba(236,72,153,.40),transparent 70%)}
.cover .grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);background-size:12mm 12mm;mask-image:radial-gradient(120mm 150mm at 30% 40%,#000,transparent 80%)}
.cover .txt{position:absolute;left:18mm;top:22mm;bottom:20mm;width:88mm;display:flex;flex-direction:column}
.cover .for{font-size:8.5pt;letter-spacing:.22em;text-transform:uppercase;color:#aab4d4;display:flex;align-items:center;gap:3mm}
.cover .for:before{content:"";width:9mm;height:1.2mm;background:var(--grad);border-radius:1mm}
.cover h1{font-size:44pt;line-height:.98;margin:20mm 0 6mm;font-weight:700;letter-spacing:-.01em}
.cover h1 em{font-style:normal;background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.cover .role{font-size:15pt;font-weight:600;color:#e6ebff;margin:0 0 6mm}
.cover .headline{font-size:11pt;color:#b9c2e0;max-width:84mm}
.cover .meta{margin-top:auto;font-size:9pt;color:#aab4d4;line-height:1.7}.cover .meta b{color:#fff;font-weight:600}
.collage{position:absolute;right:7mm;top:26mm;width:92mm;height:240mm}
.card{position:absolute;padding:2mm;background:#fff;border-radius:2.5mm;box-shadow:0 8mm 16mm rgba(0,0,0,.5);transform:rotate(var(--r))}
.card img{width:100%;height:100%;object-fit:cover;border-radius:1.4mm;display:block}
/* project pages */
.page .rail{position:absolute;left:0;top:0;right:0;height:3mm;background:var(--grad)}
.page .inner{position:absolute;left:16mm;right:16mm;top:15mm;bottom:17mm;display:flex;flex-direction:column}
.top{display:flex;justify-content:space-between;align-items:baseline;font-size:8pt;letter-spacing:.18em;text-transform:uppercase;color:var(--mut)}
.top b{color:var(--ink)}
.head{display:flex;gap:6mm;align-items:flex-start;margin:5mm 0 3mm}
.num{font-size:40pt;line-height:.9;font-weight:700;background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent;min-width:20mm}
.head h2{font-size:20pt;line-height:1.1;margin:0 0 1.2mm;font-weight:700;letter-spacing:-.005em}
.sub{display:flex;gap:3mm;align-items:center;flex-wrap:wrap;color:var(--mut);font-size:9.5pt}
.pill{display:inline-block;font-size:7.5pt;letter-spacing:.08em;text-transform:uppercase;border-radius:99px;padding:.6mm 2.6mm;background:#ece9ff;color:#5b3fd0;font-weight:600}
.summary{margin:2mm 0 3.5mm;color:#2a3246}
.why{position:relative;border-radius:3mm;padding:3.2mm 4.5mm 3.2mm 6mm;background:#fff;box-shadow:0 1.5mm 5mm rgba(20,30,60,.08);margin-bottom:3.5mm}
.why:before{content:"";position:absolute;left:0;top:0;bottom:0;width:1.6mm;border-radius:3mm 0 0 3mm;background:var(--grad)}
.why b{color:#5b3fd0}
.tags{margin-bottom:3.5mm}.tags span{display:inline-block;font-size:8pt;border:1px solid #d7dbea;border-radius:99px;padding:.4mm 2.8mm;margin:0 1.5mm 1.5mm 0;color:#41496a;background:#fff}
.gal{flex:1;min-height:0}
.row{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:7mm;margin-bottom:5mm}
.row.story{gap:8mm}
figure{margin:0;position:relative}
figure img{width:100%;height:calc(var(--h) * var(--k,1));object-fit:cover;display:block;border-radius:2.4mm;box-shadow:0 1mm 4mm rgba(20,30,60,.16)}
figcaption{font-size:7.8pt;color:var(--mut);margin-top:1.3mm;line-height:1.3}
.step{position:absolute;left:2mm;top:2mm;z-index:2;width:5.8mm;height:5.8mm;border-radius:50%;background:var(--ink);color:#fff;font-size:8pt;font-weight:700;display:flex;align-items:center;justify-content:center}
.row.story figure:not(:last-child):after{content:"\\2192";position:absolute;right:-7.4mm;top:calc(var(--h) * var(--k,1) / 2 - 3mm);width:6.6mm;height:6.6mm;border-radius:50%;background:var(--grad);color:#fff;font-size:10pt;line-height:6.6mm;text-align:center;z-index:3;box-shadow:0 1mm 3mm rgba(60,40,160,.35)}
.noimg{min-height:58mm;border-radius:4mm;background:linear-gradient(135deg,#eef2ff,#f7eefe 55%,#ffeef6);display:flex;align-items:center;padding:12mm;color:#2a3246;font-size:15pt;line-height:1.35;font-weight:600}
.links{margin-top:auto;padding-top:2mm;font-size:9pt}.links a{color:#3b4fd8;text-decoration:none;font-weight:600;margin-right:5mm}
.foot{position:absolute;left:16mm;right:16mm;bottom:8mm;display:flex;justify-content:space-between;font-size:7.5pt;color:#8a92a8}
/* closing page */
.end{background:#080b16;color:#fff}
.end .glow{position:absolute;inset:0;background:radial-gradient(90mm 90mm at 85% 12%,rgba(236,72,153,.4),transparent 70%),radial-gradient(100mm 100mm at 10% 90%,rgba(59,130,246,.45),transparent 70%)}
.end .inner{position:absolute;left:18mm;right:18mm;top:30mm;bottom:20mm;display:flex;flex-direction:column}
.end h2{font-size:34pt;line-height:1.02;margin:0 0 6mm;font-weight:700}.end h2 em{font-style:normal;background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.end p.lead{color:#b9c2e0;max-width:120mm;margin:0 0 12mm}
.btns{display:flex;flex-direction:column;gap:4mm}
.btn{display:flex;justify-content:space-between;align-items:center;text-decoration:none;color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:3mm;padding:4mm 6mm;background:rgba(255,255,255,.06)}
.btn b{font-size:13pt}.btn span{font-size:9pt;color:#aab4d4}
.end .meta{margin-top:auto;color:#aab4d4;font-size:9.5pt;line-height:1.8}
`;

const projectPage = ({ proj, why, items }, idx) => `<section class="page"><div class="rail"></div><div class="inner">
<div class="top"><span><b>Portfolio</b> &nbsp;/&nbsp; ${esc(fullName)}</span><span>Prepared for ${esc(payload.company)}</span></div>
<div class="head"><div class="num">${pg(idx + 1)}</div><div><h2>${esc(proj.title)}</h2><div class="sub"><span>${esc(proj.role)}</span>${proj.internal ? `<span class="pill">${esc(proj.internalLabel || 'Internal project')}</span>` : ''}</div></div></div>
<div class="summary">${esc(proj.summary)}</div>
<div class="why"><b>Why this matters for ${esc(payload.company)}.</b> ${esc(why)}</div>
<div class="tags">${(proj.tags || []).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
<div class="gal">${items.length ? gallery(items) : `<div class="noimg">${esc(proj.internal ? (proj.internalNote || 'Internal company work. Described here; visuals are omitted for confidentiality.') : proj.summary)}</div>`}</div>
${(proj.links || []).length ? `<div class="links">${proj.links.map((l) => `<a href="${esc(l.url)}">${esc(l.label.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`).join('')}</div>` : ''}
</div><div class="foot"><span>${esc(contact.join('  \u00B7  '))}</span><span>${pg(idx + 2)} / ${pg(pageCount)}</span></div></section>`;

const endLinks = [
  ...groups.flatMap((g) => routeLinks(g).map((l) => ({ ...l, note: GROUP_LABEL[g] }))),
  ...extraLinks.map((l) => ({ label: l.label || l.url, url: l.url, note: '' })),
].filter((l, i, a) => a.findIndex((x) => x.url === l.url) === i);

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<section class="page cover"><div class="glow"></div><div class="grid"></div>
<div class="txt"><div class="for">Portfolio prepared for ${esc(payload.company)}</div>
<h1>${esc(firstWords)}${firstWords ? '<br>' : ''}<em>${esc(lastWord)}</em></h1>
<div class="role">${esc(payload.role)}</div><div class="headline">${esc(headline)}</div>
<div class="meta">${contact.map((c, i) => (i === 0 ? `<b>${esc(c)}</b>` : esc(c))).join('<br>')}${coverLinks.length ? '<br>' + coverLinks.map(esc).join('<br>') : ''}</div></div>
<div class="collage">${cover.map((c, i) => `<div class="card" style="${spots[i]}"><img src="${c.src}"></div>`).join('')}</div></section>
${chosen.map((c, i) => projectPage(c, i)).join('\n')}
${endLinks.length ? `<section class="page end"><div class="glow"></div><div class="inner"><h2>More work,<br><em>links and case studies.</em></h2>
<p class="lead">The full galleries, repositories and case studies behind these pages.</p>
<div class="btns">${endLinks.map((l) => `<a class="btn" href="${esc(l.url)}"><b>${esc(l.label)}</b><span>${esc(l.note || l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</span></a>`).join('')}</div>
<div class="meta">${contact.map(esc).join('<br>')}</div></div></section>` : ''}
</body></html>`;

const outAbs = path.resolve(root, out);
fs.mkdirSync(path.dirname(outAbs), { recursive: true });
if (args.includes('--html-only')) { fs.writeFileSync(outAbs.replace(/\.pdf$/i, '.html'), html); console.log('wrote html'); process.exit(0); }
const { launchChromium } = await import(pathToFileURL(path.join(repo, 'generate-pdf.mjs')).href);
const browser = await launchChromium({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  // fit check: shrink a page's images step by step until nothing overflows its A4 page
  const fit = await page.evaluate(() => {
    const report = [];
    document.querySelectorAll('.page .inner').forEach((inner, idx) => {
      const page = inner.parentElement; let k = 1, guard = 0;
      const over = () => inner.scrollHeight > inner.clientHeight + 1 || [...inner.children].some((c) => c.getBoundingClientRect().bottom > page.getBoundingClientRect().bottom - 20);
      while (over() && k > 0.45 && guard++ < 14) { k = +(k * 0.93).toFixed(3); page.style.setProperty('--k', k); }
      report.push({ page: idx + 1, scale: k, overflow: over() });
    });
    return report;
  });
  for (const f of fit) if (f.scale < 1 || f.overflow) console.log(`portfolio: page ${f.page} images scaled to ${Math.round(f.scale * 100)}%${f.overflow ? ' (still tight: shorten the text or drop an image)' : ''}`);
  const previewDir = opt('--preview-dir'); // optional: one PNG per page, after fitting (for checking the layout)
  if (previewDir) { fs.mkdirSync(previewDir, { recursive: true }); await page.setViewportSize({ width: 794, height: 1123 }); const els = await page.$$('.page'); for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(previewDir, `p${i + 1}.png`) }); }
  await page.pdf({ path: outAbs, format: 'A4', printBackground: true, preferCSSPageSize: true });
} finally { await browser.close(); }
console.log(`portfolio: wrote ${outAbs} (${chosen.length} projects, ${(fs.statSync(outAbs).size / 1024).toFixed(0)} KB)`);
