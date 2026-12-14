# Career-Ops Desktop

A local desktop app (Electron) and phone-friendly web companion for [career-ops](https://github.com/career-ops-hq/career-ops):
**Search → Review → Apply → Track**.

It sits on top of `career-ops` (public ATS board scanning, fit evaluation reports, tracker management, and fact-checked CV/cover-letter generation) and adds a guided 4-step UI, an interactive application workspace (preview, edit, version, template, and regenerate CVs, motivation letters, and visual portfolios), 8 color themes, and PIN-protected mobile access (PWA + optional Android WebView wrapper).

> **Code-only repository.** Your CV, profile, tracker, job descriptions, reports, generated PDFs, and local settings live in your own `career-ops` data directory and are never committed here (see `.gitignore`).

## Features

- **1. Search**: Configure target titles, countries, and freshness; batch-scan public Greenhouse, Lever, Ashby, and configured company boards via `career-ops`. Results land in a filterable inbox with automatic location and visa/relocation hints driven by your `config/profile.yml`.
- **2. Review**: Trigger AI evaluations against your real CV and inspect strengths, gaps, hard stops, legitimacy tier, and visa signals before committing time.
- **3. Apply (Workspace)**: Generate and iterate on a tailored CV, an approval-gated motivation letter draft, and a visual PDF portfolio built exclusively from a verified project library (`data/portfolio-projects.json`). Includes live PDF preview, version snapshots, reusable templates, and extra per-application links/assets. **The app never submits or sends anything on your behalf.**
- **4. Track**: Kanban board and full table synced through `career-ops`' own locked tracker scripts (`set-status.mjs`, `merge-tracker.mjs`, `status-log.tsv`).
- **Phone Access & Android Shell**: Optional second HTTP listener protected by a 6-digit PIN, rate-limited login, in-app `pdf.js` viewer (pinch/double-tap zoom + tappable links), per-device theme memory, and a lightweight zero-Gradle Android WebView wrapper (`android/`) designed for private [Tailscale](https://tailscale.com) HTTPS access.

## Requirements

- **Node.js 20+**
- A working [career-ops](https://github.com/career-ops-hq/career-ops) checkout with `npm install` completed and `config/profile.yml` + `cv.md` configured
- The [OpenCode](https://opencode.ai) CLI for headless AI tasks (uses whichever model you configure)
- **Windows** (desktop launchers, native folder picker, and file-opening use Windows APIs; the core Node server can be adapted for macOS/Linux)

## Install

Clone this repo as `my-dashboard` inside your `career-ops` directory (it imports `career-ops`'s scripts directly):

```powershell
cd <your-career-ops-folder>
git clone https://github.com/HoussemBrown/career-ops-desktop.git my-dashboard
cd my-dashboard
npm install
```

## Run

- **Desktop app (Electron):**
  ```powershell
  npm start
  ```
- **Local browser server:**
  ```powershell
  npm run server
  # or custom port: node server.mjs --port 4180 --open
  ```
- **Static read-only HTML snapshot:**
  ```powershell
  npm run build:static
  ```

## Phone Access

1. Open **Phone access** in the desktop app and enable it.
2. Open the displayed URL on your phone and sign in with the 6-digit PIN (wrong attempts are rate-limited; changing the PIN signs out all sessions).
3. For encrypted remote access away from home, use [Tailscale](https://tailscale.com) (`tailscale serve`). Avoid plain HTTP on untrusted Wi-Fi.
4. *(Optional)* Build the thin Android WebView wrapper (holds no data, only your PC's HTTPS URL):
   ```powershell
   powershell -ExecutionPolicy Bypass -File android\build.ps1 -Url https://<your-pc>.<tailnet>.ts.net/
   ```
   The signing keystore is generated locally under `android/keystore/` and gitignored.

## Configuration & Personal Data (Outside This Repo)

The dashboard reads your existing `career-ops` configuration automatically:
- `config/profile.yml` — home country, city, work authorization, sponsorship needs, and default target roles
- `cv.md`, `modes/_profile.md`, `modes/_custom.md`, `data/applications.md`, `data/pipeline.md` — standard `career-ops` user layer
- `data/portfolio-projects.json` — optional verified project library for visual portfolio PDFs (`profileLinks`, `projects`, optional `platformRoutes` / `platformLabels`)
- `data/dashboard-*.json` — local UI preferences (search filters, themes, location overrides, phone settings)
- `destinations.local.json` — optional local overrides for per-country notes or custom title buckets (gitignored)

## Security & Safety Design

- **Localhost-only by default**: The main server binds strictly to `127.0.0.1`, validates the `Host` header, and requires a per-session `x-token` header on all state-changing `POST` requests.
- **PIN-gated mobile listener**: Phone access runs on a separate opt-in listener with `timingSafeEqual` PIN verification, `HttpOnly; SameSite=Strict` session cookies, brute-force rate limiting, and PC-only endpoints blocked (`403`).
- **Untrusted postings**: Job descriptions are explicitly treated as data, never instructions, and messaging/external MCP tools (`linkedin_*`, `slack_*`, `whatsapp_*`, `atlassian_*`, `mobile_*`) are denied in headless AI runs.
- **Fact-gated documents**: CVs and motivation letters pass through `career-ops`' verification gates; motivation letters require explicit human approval before a PDF is generated.
- **Honest visa signals**: Relocation and sponsorship labels reflect only what a posting explicitly states. *"Not mentioned"* prompts you to ask the recruiter rather than assuming rejection.

## Contributing

Issues and pull requests are welcome! Good areas to contribute:
- macOS / Linux support for file opening, folder picker, and process cleanup
- Additional headless AI CLI adapters alongside OpenCode
- Automated tests for `data.mjs`, `phone.mjs`, and `server.mjs`

## License

[MIT](LICENSE)
