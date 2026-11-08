# Job Search Dashboard

A local desktop app (Electron) and phone-friendly web app for running a job search with AI help:
**Search -> Review -> Apply -> Track**. It sits on top of [career-ops](https://github.com/career-ops-hq/career-ops)
(scanning, evaluation reports, the tracker and CV/letter generation) and adds a guided interface, an application
workspace (preview, edit and regenerate the CV, motivation letter and portfolio) and optional phone access.

> This repository holds **code only**. Your CV, tracker, job descriptions, reports, generated documents and settings
> live in your own career-ops folder and are never part of this repo (see `.gitignore`).

## What it does
- **Search**: batch-scans public job boards using career-ops' scanners; results land in an inbox with location and visa hints.
- **Review**: the AI checks each job against your CV and explains the fit.
- **Apply**: the AI drafts a tailored CV, a motivation letter (you approve it) and a portfolio built from a verified project library. You preview and edit everything, then submit on the company's own page. **The app never submits or sends anything for you.**
- **Track**: applications, status history and notes, kept in the career-ops tracker through its own scripts.

## Requirements
- Node.js 20+ and a working [career-ops](https://github.com/career-ops-hq/career-ops) checkout (run `npm install` there once).
- The [OpenCode](https://opencode.ai) CLI for the AI steps (it is called headless; use whichever model you configured).
- Windows (the launchers and file-opening use Windows commands).

## Install
```powershell
cd <your career-ops folder>
git clone <this repo> my-dashboard
cd my-dashboard
npm install
```
The folder must be named `my-dashboard` and sit inside career-ops, because it imports career-ops' scripts.

## Run
- Desktop app: `node_modules\electron\dist\electron.exe .` (or make a shortcut to it).
- In a browser instead: `node server.mjs --open`.
- Static snapshot (read-only): `node build.mjs --open`.

## Use it on your phone
In the desktop app press **Phone access**, turn it on, and open the shown address on your phone. A 6-digit PIN
protects it, wrong guesses are rate-limited, and the data stays on your PC (the app must be running).
Away from home, use [Tailscale](https://tailscale.com) so the connection is encrypted. On plain public Wi-Fi the PIN is not encrypted.

## Your own data files (all kept outside this repo)
`data/portfolio-projects.json` (verified project library for portfolios), `data/dashboard-*.json` (settings),
`destinations.local.json` (optional per-country figures), plus career-ops' `cv.md`, `config/profile.yml`, `data/applications.md`.

## Safety notes
- Job postings are treated as untrusted text. The AI is told to ignore instructions inside them and not to use messaging tools.
- The CV and letter go through career-ops' fact checks, so invented numbers are blocked.
- Visa and relocation labels come only from what a posting says. "Not mentioned" means ask the recruiter, not "no".