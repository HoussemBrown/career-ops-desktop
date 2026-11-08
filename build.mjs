#!/usr/bin/env node
// Static snapshot of the dashboard (read-only, no actions work in a snapshot).
//   node my-dashboard/build.mjs [--open] [--out FILE]
// For the real app run the desktop shortcut, or: node my-dashboard/server.mjs --open
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { root, renderHtml } from './data.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const outFile = path.resolve(opt('--out', path.join(root, 'output', 'dashboard.html')));
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const { html, data } = renderHtml((rel) => path.relative(path.dirname(outFile), path.resolve(root, rel)).replace(/\\/g, '/'));
fs.writeFileSync(outFile, html);
console.log(`Wrote ${outFile}  (${data.rows.length} tracker rows, ${data.inbox.length} inbox)`);
if (args.includes('--open')) spawn('cmd', ['/c', 'start', '', outFile], { detached: true, stdio: 'ignore' }).unref();
