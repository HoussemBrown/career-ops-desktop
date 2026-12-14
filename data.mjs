// my-dashboard/data.mjs: everything the job manager reads. Pure read-side; writes live in server.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, '..');
const imp = (p) => import(pathToFileURL(path.join(repo, p)).href);

const { getCareerOpsRoot, resolveTrackerPath } = await imp('path-resolver.mjs');
export const tp = await imp('tracker-parse.mjs');
const jy = await imp('node_modules/js-yaml/dist/js-yaml.mjs');
export const yaml = jy.default ?? jy;

export const root = getCareerOpsRoot();
export const CFG = JSON.parse(fs.readFileSync(path.join(here, 'destinations.json'), 'utf8'));
// Personal, indicative per-country figures live in destinations.local.json, which is never committed.
try {
  const local = JSON.parse(fs.readFileSync(path.join(here, 'destinations.local.json'), 'utf8').replace(/^\uFEFF/, ''));
  for (const c of CFG.countries) if (local.pdf && local.pdf[c.id]) c.pdf = local.pdf[c.id];
  if (Array.isArray(local.titles)) CFG.titles = local.titles;
  if (local.source) CFG.source = local.source;
} catch { /* optional file */ }
export const trackerFile = () => resolveTrackerPath(root);
export const pad3 = (n) => String(n).padStart(3, '0');
export const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'job';
export const appKey = (num, company) => `${pad3(num)}-${slug(company)}`;

const dataPath = (...p) => path.join(root, 'data', ...p);
export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
}

// ---------- canonical states (templates/states.yml is the source of truth) ----------
export function loadStates() {
  const doc = yaml.load(fs.readFileSync(path.join(repo, 'templates', 'states.yml'), 'utf8'));
  const byAlias = new Map(); const list = [];
  for (const s of doc.states) {
    const entry = { id: s.id, label: s.label, group: s.dashboard_group || s.id, terminal: !!s.terminal };
    list.push(entry);
    for (const k of [s.id, s.label, ...(s.aliases || [])]) byAlias.set(String(k).toLowerCase().trim(), entry);
  }
  return { byAlias, list };
}

// ---------- locations ----------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TOKENS = CFG.countries.map((c) => ({ id: c.id, toks: c.match.map((t) => ({ t, re: new RegExp('(^|[^a-z])' + esc(t) + '([^a-z]|$)', 'i') })) }));
export function matchCountries(text) {
  const hits = [];
  for (const c of TOKENS) {
    const best = c.toks.filter((k) => k.re.test(text)).reduce((m, k) => Math.max(m, k.t.length), 0);
    if (best) hits.push({ id: c.id, len: best });
  }
  return hits.sort((a, b) => b.len - a.len).map((h) => h.id);
}
const modeOf = (t) => (/hybrid/i.test(t) ? 'Hybrid' : /on-?site/i.test(t) ? 'On-site' : /remote/i.test(t) ? 'Remote' : '');
function jdLocationLine(jd) { const m = (jd || '').match(/^\s*Location:\s*(.+)$/im); return m ? m[1].trim() : ''; }
export function resolveLocation({ num, notes, rep, jd, listed }, overrides) {
  const o = num != null ? overrides[String(num)] : null;
  let text = '', mode = '';
  if (o && o.text) { text = o.text; mode = o.mode ?? modeOf(o.text); }
  else if (listed) { text = listed; mode = modeOf(listed); }
  else if (rep && rep.where) { text = rep.where.replace(/\s*\([^)]*team\)/i, ''); mode = modeOf(rep.where); }
  else if (jdLocationLine(jd)) { text = jdLocationLine(jd); mode = modeOf(text); }
  else {
    const m = (notes || '').match(/;\s*([^;]+?),\s*(On-site|Hybrid|Remote)\)/i);
    if (m) { text = m[1].trim(); mode = m[2]; }
  }
  const countries = text ? matchCountries(text) : [];
  const region = !countries.length && (CFG.regionWords.some((w) => new RegExp('(^|[^a-z])' + w + '([^a-z]|$)', 'i').test(text)) || mode === 'Remote');
  return { locText: text, locMode: mode, countries, dest: countries[0] || (text ? (region ? 'region' : 'other') : 'unknown') };
}

// ---------- candidate profile & home location (from config/profile.yml) ----------
export function loadCandidateProfile() {
  try { return yaml.load(fs.readFileSync(path.join(root, 'config', 'profile.yml'), 'utf8')) || {}; } catch { return {}; }
}
export function getHomeContext() {
  const p = loadCandidateProfile();
  const loc = p.location || {};
  const country = String(loc.country || '').trim();
  const city = String(loc.city || '').trim();
  const authorizedIn = Array.isArray(loc.authorized_in) ? loc.authorized_in.map(String).filter(Boolean) : [];
  const needsSponsorship = !!loc.needs_sponsorship;
  const localText = [country, city, p.candidate?.location || '', ...authorizedIn].filter(Boolean).join(', ');
  const localCountryIds = new Set(matchCountries(localText));
  const localTokens = new Set();
  for (const id of localCountryIds) {
    const c = CFG.countries.find((x) => x.id === id);
    if (c) c.match.forEach((t) => localTokens.add(t.toLowerCase()));
  }
  for (const s of [country, city, ...authorizedIn]) {
    const t = String(s || '').trim().toLowerCase();
    if (t.length >= 3) localTokens.add(t);
  }
  return { country, city, authorizedIn, needsSponsorship, localCountryIds, localTokens: [...localTokens].sort((a, b) => b.length - a.length) };
}

// ---------- relocation / immigration classifier ----------
const RE = {
  blocked: /(legally eligible|authori[sz]ed|right) to work in[^.\n]{0,60}(and|&)[^.\n]{0,20}reside|only (hire|consider)[^.\n]{0,80}(reside|eligible|authori)|must (be|have)[^.\n]{0,60}(citizen|permanent resident|work authori|right to work)|(no|not (able|willing|offer(ing)?)|unable|cannot|can't|do not|does not|will not)[^.\n]{0,30}sponsor/i,
  support: /visa sponsorship[^.\n]{0,40}(available|provided|offered|supported)|we (will |can |do )?sponsor|sponsor(s|ing)? (work )?visas?|relocation (assistance|package|support|bonus|allowance|benefit|help)|(help|assist|support)(ing)? (with|you with)[^.\n]{0,20}relocat|relocation (is )?(provided|offered|available|covered)/i,
  expectMove: /(willing to relocate|prioriti[sz]ing candidates[^.\n]{0,40}based in|candidates (who )?(are )?(based|located) in)/i,
};
function snippet(text, re) {
  const m = text.match(re); if (!m) return '';
  let s = m.index, e = m.index + m[0].length;
  while (s > 0 && !/[\n]/.test(text[s - 1]) && !(text[s - 1] === ' ' && /[.!?]/.test(text[s - 2] || ''))) s--;
  while (e < text.length && !/[\n]/.test(text[e]) && !(/[.!?]/.test(text[e - 1] || '') && text[e] === ' ')) e++;
  const out = text.slice(s, e).replace(/\s+/g, ' ').replace(/^[-\u2022*\s]+/, '').trim();
  return out.length > 320 ? out.slice(0, 317) + '...' : out;
}
export function relocation(locText, jd, home = getHomeContext()) {
  const loc = (locText || '').toLowerCase(); const txt = jd || ''; let ev;
  if ((ev = snippet(txt, RE.blocked))) return { reloc: 'blocked', relocNote: 'The posting states you must already be eligible/resident, or that it will not sponsor.', relocEvidence: ev };
  if ((ev = snippet(txt, RE.support))) return { reloc: 'support', relocNote: 'The posting mentions visa sponsorship or relocation help.', relocEvidence: ev };
  const homeLabel = home.country || 'your country';
  const localRe = home.localTokens.length ? new RegExp('(^|[^a-z])(?:' + home.localTokens.map(esc).join('|') + ')([^a-z]|$)', 'i') : null;
  const homeCountryRe = home.country ? new RegExp('(remote|work from home)[^.\\n]{0,60}' + esc(home.country) + '|' + esc(home.country) + '[^.\\n]{0,40}remote', 'i') : null;
  if ((localRe && /\bremote\b/i.test(loc) && localRe.test(loc)) || (homeCountryRe && homeCountryRe.test(txt))) {
    return { reloc: 'none', relocNote: `Remote from ${homeLabel}: no move or visa needed (check the contract type).`, relocEvidence: locText || (homeCountryRe ? snippet(txt, homeCountryRe) : '') };
  }
  const locCountries = matchCountries(loc);
  if (/\bremote\b/i.test(loc) && locCountries.length && home.localCountryIds.size && !locCountries.some((c) => home.localCountryIds.has(c))) {
    return { reloc: 'restricted', relocNote: 'Remote, but tied to a country you are not based in; work authorization there is likely required. Confirm.', relocEvidence: locText };
  }
  if ((ev = snippet(txt, RE.expectMove))) return { reloc: 'expect', relocNote: 'They expect you in-country or willing to relocate, but no visa or relocation help is stated. Ask.', relocEvidence: ev };
  if (localRe && localRe.test(loc)) return { reloc: 'none', relocNote: `Based in ${homeLabel}: no move needed.`, relocEvidence: locText };
  if (/\bremote\b|emea|worldwide|global|anywhere|apac/i.test(loc) && !/hybrid|on-?site/i.test(loc)) {
    return { reloc: 'remote', relocNote: home.country ? `Remote within a region; confirm whether they hire in ${home.country} and the contract type.` : 'Remote within a region; confirm hiring countries and contract type.', relocEvidence: locText };
  }
  if (!txt) return { reloc: 'unknown', relocNote: 'No posting text stored, so visa and relocation terms are unknown. Ask the recruiter.', relocEvidence: '' };
  return { reloc: 'unknown', relocNote: 'On-site/hybrid abroad and the posting says nothing about visas or relocation. This is unknown, not a no: ask the recruiter early.', relocEvidence: locText };
}
function readJd(num) {
  const p3 = pad3(num);
  try {
    const f = fs.readdirSync(path.join(root, 'jds')).find((n) => n.startsWith(p3 + '-') && /\.(txt|md)$/.test(n));
    return f ? fs.readFileSync(path.join(root, 'jds', f), 'utf8') : '';
  } catch { return ''; }
}

// ---------- reports ----------
function readReport(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const head = text.split(/\r?\n/).slice(0, 25);
  const field = (k) => { const re = new RegExp('^\\*\\*' + k + ':\\*\\*\\s*(.+)$', 'i'); for (const l of head) { const m = l.match(re); if (m) return m[1].trim(); } return ''; };
  const out = { decision: field('Decision'), legitimacy: field('Legitimacy'), archetype: field('Archetype'), url: field('URL'), strengths: [], gaps: [], hardStops: [], nextAction: '', risk: '', where: '' };
  const wm = text.match(/\|\s*\*\*Location \/ model\*\*\s*\|\s*([^|\r\n]+?)\s*\|/); if (wm) out.where = wm[1];
  let block = null; const ms = text.search(/^##\s*Machine Summary/im); const scan = ms >= 0 ? text.slice(ms) : text;
  const fence = scan.match(/```ya?ml\s*\n([\s\S]*?)```/i); if (fence && /final_decision|score:/.test(fence[1])) block = fence[1];
  if (!block) for (const m of text.matchAll(/```ya?ml\s*\n([\s\S]*?)```/gi)) if (/final_decision/.test(m[1])) { block = m[1]; break; }
  if (block) {
    try {
      const y = yaml.load(block) || {};
      out.strengths = Array.isArray(y.top_strengths) ? y.top_strengths.map(String) : [];
      out.gaps = Array.isArray(y.soft_gaps) ? y.soft_gaps.map(String) : [];
      out.hardStops = Array.isArray(y.hard_stops) ? y.hard_stops.map(String) : [];
      out.nextAction = y.next_action ? String(y.next_action) : ''; out.risk = y.risk_level ? String(y.risk_level) : '';
      if (!out.decision && y.final_decision) out.decision = String(y.final_decision);
      if (!out.legitimacy && y.legitimacy_tier) out.legitimacy = String(y.legitimacy_tier);
      if (!out.archetype && y.archetype) out.archetype = String(y.archetype);
    } catch { /* keep header fields */ }
  }
  return out;
}

// ---------- search profile (defaults come from config/profile.yml and portals.yml) ----------
function defaultSearchProfile() {
  const p = loadCandidateProfile();
  let titles = Array.isArray(p.target_roles?.primary) ? p.target_roles.primary.map(String).filter(Boolean) : [];
  if (!titles.length) {
    try {
      const py = yaml.load(fs.readFileSync(path.join(root, 'portals.yml'), 'utf8')) || {};
      if (Array.isArray(py.title_filter?.positive)) titles = py.title_filter.positive.map(String).filter(Boolean).slice(0, 20);
    } catch { /* optional */ }
  }
  return { titles, countries: [], includeRemote: true, sinceDays: 30, sources: { portals: true, atsFull: true }, model: '' };
}
export const searchProfileFile = () => dataPath('dashboard-search.json');
export const getSearchProfile = () => ({ ...defaultSearchProfile(), ...readJson(searchProfileFile(), {}) });

// ---------- tracker + inbox ----------
const normUrl = (u) => String(u || '').toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
const GENERIC_WORDS = new Set(['senior', 'lead', 'staff', 'principal', 'manager', 'head', 'junior', 'engineer', 'developer', 'artist', 'designer', 'specialist', 'analyst', 'director']);
function quickMatch(job, profile) {
  const t = job.title.toLowerCase(); let s = 1;
  const exact = profile.titles.some((p) => t.includes(p.toLowerCase()));
  if (exact) s += 2.5;
  else if ((CFG.titles || []).some((x) => x.match.some((k) => t.includes(k)))) s += 1.5;
  else {
    const words = [...new Set(profile.titles.flatMap((p) => p.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w)))];
    if (words.some((w) => t.includes(w))) s += 0.5;
  }
  if (job.countries.some((c) => profile.countries.includes(c))) s += 1; else if (job.dest === 'region') s += 0.5;
  if (/(intern\b|junior|trainee|sales|account manager|accountant|nurse|recruiter|driver)/.test(t)) s -= 1.5;
  if (/(director|head of|vp\b|principal|staff)/.test(t)) s -= 0.3;
  return Math.max(1, Math.min(5, Math.round(s * 10) / 10));
}
function parseInbox(trackerUrls, overrides, profile, home) {
  const file = dataPath('pipeline.md'); if (!fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('- [ ] ')) continue;
    const segs = line.slice(6).split(' | ').map((s) => s.trim());
    const url = segs[0]; if (!/^https?:\/\//i.test(url)) continue;
    if (trackerUrls.has(normUrl(url))) continue;
    const job = { id: crypto.createHash('sha1').update(normUrl(url)).digest('hex').slice(0, 10), url, company: segs[1] || '', title: segs[2] || '', listed: '', comp: '', posted: '', rank: null, rankReason: '', trust: '', yrs: '', note: '' };
    let pos = 0;
    for (const s of segs.slice(3)) {
      const m = s.match(/^(posted|trust|yrs|note|rank):\s*(.*)$/i);
      if (m) {
        const k = m[1].toLowerCase();
        if (k === 'rank') { const r = m[2].match(/^(\d(?:\.\d)?)\/5\s*[-\u2013]\s*(.*)$/); if (r) { job.rank = parseFloat(r[1]); job.rankReason = r[2]; } }
        else job[k] = m[2];
      } else { if (pos === 0) job.listed = s; else if (pos === 1) job.comp = s; pos++; }
    }
    const loc = resolveLocation({ listed: job.listed }, overrides);
    Object.assign(job, loc);
    Object.assign(job, relocation(loc.locText, '', home));
    job.quick = quickMatch(job, profile);
    out.push(job);
  }
  return out;
}

// ---------- status history + application materials ----------
function loadHistory() {
  const file = dataPath('status-log.tsv'); const by = {};
  if (!fs.existsSync(file)) return by;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const c = line.split('\t'); if (!/^\d+$/.test(c[0] || '')) continue;
    (by[c[0]] ||= []).push({ date: c[1], from: c[2], to: c[3], source: c[4], note: c[5] || '' });
  }
  return by;
}
const KINDS = [['cv', /^cv.*\.pdf$/i], ['cover', /^(cover|letter|motivation).*\.pdf$/i], ['portfolio', /^portfolio.*\.pdf$/i]];
function artifactsFor(num, company, hrefFor) {
  const rel = path.join('output', 'applications', appKey(num, company));
  const dir = path.join(root, rel); const out = { folder: rel.replace(/\\/g, '/'), exists: fs.existsSync(dir), files: {}, summary: '' };
  if (!out.exists) return out;
  for (const f of fs.readdirSync(dir)) {
    const st = fs.statSync(path.join(dir, f));
    for (const [kind, re] of KINDS) if (re.test(f) && !out.files[kind]) out.files[kind] = { name: f, rel: path.join(rel, f).replace(/\\/g, '/'), href: hrefFor(path.join(rel, f)), size: st.size, mtime: st.mtimeMs };
  }
  out.draft = fs.existsSync(path.join(dir, 'cover-letter-draft.json'));
  const sum = path.join(dir, 'SUMMARY.md'); if (fs.existsSync(sum)) out.summary = fs.readFileSync(sum, 'utf8').slice(0, 3000);
  return out;
}

// ---------- collect ----------
export function collect(hrefFor) {
  const { byAlias, list } = loadStates();
  const overrides = readJson(dataPath('dashboard-locations.json'), {});
  const profile = getSearchProfile();
  const home = getHomeContext();
  const history = loadHistory();
  const flags = readJson(dataPath('dashboard-flags.json'), {});
  const trackerPath = trackerFile(); const rows = []; let trackerFound = false;
  if (fs.existsSync(trackerPath)) {
    trackerFound = true;
    const lines = fs.readFileSync(trackerPath, 'utf8').split(/\r?\n/);
    const colmap = tp.resolveColumns(lines); const dir = path.dirname(trackerPath);
    const abs = (rel) => path.resolve(dir, rel);
    for (const line of lines) {
      const r = tp.parseTrackerRow(line, colmap); if (!r) continue;
      const st = byAlias.get(String(r.status).replace(/\*/g, '').toLowerCase().trim());
      const link = (cell) => { const t = tp.firstLinkTarget(cell); return t && !/^https?:/i.test(t) ? t.split('#')[0] : null; };
      const reportRel = link(r.report); const pdfRel = link(r.pdf) || (r.pdf && /\.pdf$/i.test(r.pdf) ? r.pdf : null);
      const rep = reportRel ? readReport(abs(reportRel)) : null; const jd = readJd(r.num);
      const loc = resolveLocation({ num: r.num, notes: r.notes, rep, jd, listed: r.location }, overrides);
      const rl = relocation(loc.locText, jd, home);
      const hay = (r.role + ' ' + (rep?.archetype || '')).toLowerCase();
      const score = parseFloat(String(r.score).replace(/\/5.*$/, ''));
      rows.push({
        num: r.num, key: appKey(r.num, r.company), date: r.date, company: r.company, role: r.role,
        score: Number.isFinite(score) ? score : null,
        status: st ? st.label : (r.status || 'Unknown'), group: st ? st.group : 'unknown', terminal: st ? st.terminal : false,
        url: r.url || rep?.url || '', notes: r.notes || '', ...loc, ...rl,
        titles: (CFG.titles || []).filter((x) => x.match.some((k) => hay.includes(k))).map((x) => x.id),
        reportHref: reportRel && fs.existsSync(abs(reportRel)) ? hrefFor(path.relative(root, abs(reportRel))) : null,
        pdfHref: pdfRel && fs.existsSync(abs(pdfRel)) ? hrefFor(path.relative(root, abs(pdfRel))) : null,
        decision: rep?.decision || '', legitimacy: rep?.legitimacy || '', archetype: rep?.archetype || '',
        strengths: rep?.strengths || [], gaps: rep?.gaps || [], hardStops: rep?.hardStops || [], nextAction: rep?.nextAction || '', risk: rep?.risk || '',
        history: history[String(r.num)] || [], materials: artifactsFor(r.num, r.company, hrefFor), started: !!flags[String(r.num)],
      });
    }
  }
  const inbox = parseInbox(new Set(rows.map((r) => normUrl(r.url)).filter(Boolean)), overrides, profile, home);
  const lib = readJson(dataPath('portfolio-projects.json'), null);
  return {
    sig: signature(), generatedAt: new Date().toISOString(), trackerFound, trackerPath: path.relative(root, trackerPath) || trackerPath,
    homeCountry: home.country || '',
    states: list, countries: CFG.countries.map(({ id, label, pdf }) => ({ id, label, pdf: pdf || null })), titleDefs: CFG.titles || [], cfgSource: CFG.source,
    profile, rows, inbox,
    portfolio: lib ? { projects: (lib.projects || []).length, links: Object.entries(lib.profileLinks || {}).filter(([, v]) => v).map(([k]) => k), images: (lib.projects || []).reduce((n, p) => n + (p.images || []).length, 0) } : null,
  };
}

// ---------- change signature (cheap: lets the UI know when to re-read) ----------
export function signature() {
  const parts = [trackerFile(), dataPath('pipeline.md'), dataPath('status-log.tsv'), dataPath('dashboard-search.json'), dataPath('dashboard-locations.json'), dataPath('dashboard-flags.json')];
  const mt = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  let sig = parts.map(mt).join(',');
  for (const d of ['reports', 'output/applications']) {
    try {
      const base = path.join(root, d); let m = 0;
      const walk = (p, depth) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); m = Math.max(m, mt(f)); if (e.isDirectory() && depth < 2) walk(f, depth + 1); } };
      walk(base, 0); sig += ',' + m;
    } catch { sig += ',0'; }
  }
  return sig;
}

export function renderHtml(hrefFor, token = '', opts = {}) {
  const data = collect(hrefFor); data.remote = !!opts.remote;
  const tpl = fs.readFileSync(path.join(here, 'template.html'), 'utf8')
    .replace(/\/\*__INCLUDE:([\w.-]+)__\*\//g, (_, f) => fs.readFileSync(path.join(here, f), 'utf8'));
  const safe = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  return { html: tpl.replace('/*__DATA__*/null', safe(data)).replace('/*__TOKEN__*/""', JSON.stringify(token)).replace(/__THEME__/g, /^[a-z]{3,12}$/.test(opts.theme || '') ? opts.theme : 'midnight'), data };
}
