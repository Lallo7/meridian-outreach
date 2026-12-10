# Meridian — Worldwide Cold Outreach & Proof Engine

Local-first automated cold outreach pipeline and command workspace for discovering local businesses **anywhere in the world**, auditing their web presence, building custom proof assets, and preparing personalized email drafts and call scripts.

## Core Capabilities

- **Worldwide Targeting via 3D WebGL Earth (`src/dashboard/geo.ts`, `src/dashboard/index.html`)**
  - Interactive Three.js globe rendered locally with Natural Earth vectors (`world-atlas` + `topojson-client`), 3D country borders, atmospheric glow, and smooth zoom/inertia.
  - Global city search across `cities.json` (172,220 cities worldwide) plus **click-anywhere** landmass raycasting reverse-lookup (`GET /api/geo/reverse`).
  - **Live Scanned Market Pillars**: 3D vertical bars and rings sized by SQLite lead count and colored by `no_site` / `weak_site` / `decent_site` ratio.
  - **Floating City Intel HUD & Safe Campaign Queue**: Shows existing lead counts, untouched niche suggestions, 14-day duplicate scan protection, and sequential multi-city queueing with randomized 15–30s cooldowns (`Pause` / `Resume` / `Cancel`).
- **Command Overview & Header Live Debugger (`src/dashboard/server.ts`, `src/dashboard/index.html`)**
  - Real-time telemetry hero with proof coverage and contactability rings, classification mix bar, 4×2 click-to-filter KPIs, niche conversion funnel, 1-click batch operations, and live connection checks.
  - Header bar **Logs** pill and slide-over debugger capturing UI interactions, API calls with latency/status, JS runtime errors, and server ring-buffer logs (`All` / `UI` / `API` / `Server` / `Errors`, copyable as JSON).
- **Three-Group Proof Builder (`src/pipeline/proof-builder.ts`)**
  - **`no_site`** — Template-based prototype engine (`src/pipeline/template-selector.ts`, `src/pipeline/template-renderer.ts`) using 20 curated MIT HTML/CSS/JS websites in `templates/preview/library/` indexed in `templates/preview/registry/templates.json`, Handlebars data injection, Sharp/Playwright QA (`src/pipeline/template-qa.ts`), and a local preview gallery (`/gallery/`).
  - **`weak_site`** — Mobile + desktop audit page (`templates/audit/audit.html`) with live audit findings and a neural voiceover.
  - **`decent_site`** — Side-by-side local competitor comparison page (`templates/compare/compare.html`).
- **Voice Studio (`src/pipeline/voiceover.ts`, `src/pipeline/kokoro-worker.ts`)**
  - Neural TTS using local Kokoro-82M (`kokoro-js`) with Edge TTS fallback, voice auditioning, speed slider, per-lead custom scripts, and bulk weak-site audio regeneration.
- **Outreach Pipeline, Dialer & Compliance**
  - **Local AI**: Optional Ollama (`src/pipeline/local-ai.ts`) email personalization and Call Prep script generation.
  - **Call Mode**: Queue-driven dialer prioritizing replies and phone-only leads with call outcome tracking.
  - **Compliance**: Body under 120 words, 4–7 word subjects, opt-out line (`CAN-SPAM` / `GDPR` / `PECR`), persistent SQLite Do-Not-Contact list, and automated Day-3 / Day-7 follow-ups.
  - **Integrations**: Optional Gmail Drafts & reply/opt-out check (`src/pipeline/gmail-sync.ts`), Netlify deployment (`src/pipeline/deployer.ts`), and Notion CRM sync (`src/sync/notion.ts`).

## Quick Start

1. **Install dependencies**:
   ```powershell
   npm.cmd install
   ```
2. **Configure sender identity** in `config/profile.json` and optional keys in `.env` (copy `.env.example`).
3. **Initialize the local SQLite database**:
   ```powershell
   npm.cmd run cli -- init
   ```
4. **Launch the Meridian Web Dashboard**:
   ```powershell
   npm.cmd run dashboard
   ```
   Or double-click `START-DASHBOARD.bat`, then open `http://127.0.0.1:4173`.
5. **Build the Template Preview Gallery** (optional verification of all 20 templates):
   ```powershell
   npm.cmd run cli -- templates-gallery
   ```
6. **Deploy generated proof sites to Netlify (optional)**:
   ```powershell
   npx.cmd netlify-cli login
   npm.cmd run cli -- deploy
   ```

## CLI Commands

| Command | Description |
| :--- | :--- |
| `npm.cmd run dashboard` | Start the Meridian dashboard & proof server on `http://127.0.0.1:4173` |
| `npm.cmd run cli -- init` | Initialize SQLite DB and verify profile config + Ollama health |
| `npm.cmd run cli -- prospect -n <niche> -c <city> --country <country>` | Run end-to-end prospecting for any city and niche worldwide |
| `npm.cmd run cli -- ingest -i <file>` | Filter, audit sites, extract published emails, build proofs, draft emails |
| `npm.cmd run cli -- templates-gallery` | Render & QA all 20 curated templates and build `/gallery/` |
| `npm.cmd run cli -- preview` | Serve `dist/sites/` locally on `http://127.0.0.1:4173` |
| `npm.cmd run cli -- deploy` | Deploy `dist/sites/` to Netlify |
| `npm.cmd run cli -- mark-sent --id <n>` | Mark lead sent and schedule Day-3 follow-up |
| `npm.cmd run cli -- followups --draft` | Generate due Day-3 / Day-7 follow-up drafts |
| `npm.cmd run cli -- dnc-add --email <e>` | Add email, phone, or domain to Do-Not-Contact list |
| `npm.cmd run cli -- sync-notion` | Push local SQLite leads to Notion CRM |
| `npm.cmd run cli -- report` | Print JSON summary of all tracked leads |
| `npm.cmd run typecheck` | Run TypeScript typechecking (`tsc --noEmit`) |
| `npm.cmd test` | Run automated pipeline tests |
| `npm.cmd run smoke` | Run smoke checks (SQLite, Playwright, PageSpeed, TTS) |
