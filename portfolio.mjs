#!/usr/bin/env node
// Tailored portfolio PDF.
//   node my-dashboard/portfolio.mjs --payload payload.json --out output/applications/NNN-company/portfolio.pdf [--html-only]
// payload: { "company": "...", "role": "...", "headline": "optional", "projects": [ { "id": "automockup", "whyRelevant": "one sentence" } ] }
// Facts come ONLY from data/portfolio-projects.json (verified library) and config/profile.yml.
// The AI chooses which projects to show and writes the "why relevant" line; it cannot add projects or facts.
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

// Link routing (the candidate's rule): 3D and graphic design work -> Behance + ArtStation; AI-related work -> YouTube + LinkedIn.
const PROFILE = lib.profileLinks || {};
const ROUTE = { '3d': ['behance', 'artstation'], ai: ['youtube', 'linkedin'] };
const NAMES = { behance: 'Behance', artstation: 'ArtStation', youtube: 'YouTube', linkedin: 'LinkedIn' };
const GROUP_LABEL = { '3d': '3D and graphic design', ai: 'AI work' };
const routeLinks = (platform) => (ROUTE[platform] || []).filter((k) => PROFILE[k]).map((k) => ({ label: NAMES[k], url: PROFILE[k] }));
const picks = Array.isArray(payload.projects) ? payload.projects : [];
if (picks.length < 1 || picks.length > 5) die('choose between 1 and 5 projects');
const byId = new Map(lib.projects.map((p) => [p.id, p]));
const chosen = picks.map((p) => {
  const proj = byId.get(p.id) || die(`unknown project id "${p.id}". Allowed: ${[...byId.keys()].join(', ')}`);
  const why = String(p.whyRelevant || '').trim();
  if (!why) die(`project "${p.id}" needs a whyRelevant sentence`);
  if (why.length > 300) die(`whyRelevant for "${p.id}" is ${why.length} chars; keep it under 300`);
  const imgs = Array.isArray(p.images) ? p.images.map(String).slice(0, 6) : null;
  const lnk = Array.isArray(p.links) ? p.links.map(String).filter((u) => /^https?:\/\//i.test(u)).slice(0, 5) : null;
  const own = (lnk ?? proj.links ?? []).map((u) => ({ label: u, url: u }));
  const routed = routeLinks(proj.platform).filter((r) => !own.some((o) => o.url === r.url));
  return { proj: { ...proj, images: (imgs ?? proj.images ?? []).slice(0, 6), links: [...own, ...routed] }, why };
});
const extraLinks = (Array.isArray(payload.links) ? payload.links : []).map((l) => (typeof l === 'string' ? { label: l, url: l } : l)).filter((l) => l && /^https?:\/\//i.test(l.url || '')).slice(0, 12);
if (!payload.company || !payload.role) die('payload needs company and role');

function imageTag(rel) {
  try {
    const abs = path.resolve(root, rel); if (!abs.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(abs)) return '';
    const ext = path.extname(abs).slice(1).toLowerCase().replace('jpg', 'jpeg');
    if (!['png', 'jpeg', 'webp', 'gif'].includes(ext)) return '';
    return `<img src="data:image/${ext};base64,${fs.readFileSync(abs).toString('base64')}">`;
  } catch { return ''; }
}
const groups = [...new Set(chosen.map(({ proj }) => proj.platform).filter((g) => ROUTE[g]))];
const coverLinks = groups.map((g) => `${GROUP_LABEL[g]}: ` + routeLinks(g).map((l) => `${l.label} ${l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}`).join('  \u00B7  ')).filter((s) => !s.endsWith(': '));
const contact = [cand.email, cand.location, cand.linkedin].filter(Boolean).join('  \u00B7  ');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:0}
*{box-sizing:border-box}body{margin:0;font:11pt/1.5 "Segoe UI",Arial,sans-serif;color:#1c2330}
.cover{height:297mm;padding:26mm 22mm;background:linear-gradient(135deg,#1e4fbf,#6d28d9);color:#fff;display:flex;flex-direction:column;justify-content:space-between;page-break-after:always}
.cover h1{font-size:34pt;margin:0 0 4mm;line-height:1.1}.cover .role{font-size:15pt;color:#fff;margin:0}.cover .for{font-size:11pt;letter-spacing:.12em;text-transform:uppercase;opacity:.75;margin-bottom:5mm}
.cover .headline{font-size:13pt;max-width:150mm;opacity:.95}.cover .meta{font-size:10pt;opacity:.85}
.page{padding:20mm 22mm;page-break-after:always}.page:last-child{page-break-after:auto}
h2{font-size:15pt;margin:0 0 1mm}.role{color:#6a7385;font-size:10pt;margin-bottom:4mm}
.why{background:#eef3ff;border-left:3px solid #2f6ff0;padding:3mm 4mm;border-radius:2mm;margin:4mm 0}.why b{color:#2f6ff0}
.tags span{display:inline-block;font-size:8.5pt;border:1px solid #cdd5e4;border-radius:99px;padding:.5mm 3mm;margin:0 1.5mm 1.5mm 0;color:#47516a}
.imgs{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin-top:4mm}.imgs img{width:100%;border-radius:2mm;border:1px solid #dde3ee}
.note{font-size:9pt;color:#6a7385;margin-top:4mm}.links a{color:#2f6ff0;margin-right:5mm}
</style></head><body>
<section class="cover"><div><div class="for">Portfolio prepared for ${esc(payload.company)}</div>
<h1>${esc(cand.full_name || 'Candidate')}</h1><div class="role">${esc(payload.role)}</div></div>
<div class="headline">${esc(payload.headline || profile.narrative?.headline || '')}</div>
<div class="meta">${esc(contact)}${coverLinks.length ? '<br>' + coverLinks.map(esc).join('<br>') : ''}</div></section>
${chosen.map(({ proj, why }) => `<section class="page"><h2>${esc(proj.title)}</h2><div class="role">${esc(proj.role)}</div>
<p>${esc(proj.summary)}</p><div class="why"><b>Why this matters for ${esc(payload.company)}.</b> ${esc(why)}</div>
<div class="tags">${(proj.tags || []).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
${(proj.images || []).length ? `<div class="imgs">${proj.images.map(imageTag).join('')}</div>` : ''}
${proj.internal ? `<div class="note">${esc(lib.internalNote || 'Internal work: described here, visuals are not shown.')}</div>` : ''}
${(proj.links || []).length ? `<div class="note links">${proj.links.map((l) => `<a href="${esc(l.url)}">${esc(l.label)}</a>`).join('')}</div>` : ''}</section>`).join('\n')}
${extraLinks.length ? `<section class="page"><h2>More work</h2><div class="role">Online portfolio and videos</div>${extraLinks.map((l) => `<p><a href="${esc(l.url)}">${esc(l.label || l.url)}</a><br><span class="note">${esc(l.url)}</span></p>`).join('')}</section>` : ''}
</body></html>`;

const outAbs = path.resolve(root, out);
fs.mkdirSync(path.dirname(outAbs), { recursive: true });
if (args.includes('--html-only')) { fs.writeFileSync(outAbs.replace(/\.pdf$/i, '.html'), html); console.log('wrote html'); process.exit(0); }
const { launchChromium } = await import(pathToFileURL(path.join(repo, 'generate-pdf.mjs')).href);
const browser = await launchChromium({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.pdf({ path: outAbs, format: 'A4', printBackground: true, preferCSSPageSize: true });
} finally { await browser.close(); }
console.log(`portfolio: wrote ${outAbs} (${chosen.length} projects, ${(fs.statSync(outAbs).size / 1024).toFixed(0)} KB)`);
