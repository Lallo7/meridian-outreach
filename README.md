# Cold Outreach System (Local-First)

Zero-budget, local-first hybrid cold outreach pipeline for small-city SMBs (USA, UK, Western Europe, Qatar, UAE).

## Quick Start

1. **Configure your identity** in `config/profile.json` (sender name, business name, booking URL, proof base URL, TTS voice).
2. **Initialize the local SQLite database**:
   ```powershell
   npm.cmd run cli -- init
   ```
3. **Run a prospecting batch**:
   - In Antigravity, invoke the saved skill `/prospect <niche> <country> <city>`.
   - Or ingest a JSON file of discovered listings directly:
     ```powershell
     npm.cmd run cli -- ingest --input runs/sample/raw-leads.json --batch sample
     ```
4. **Preview generated proofs locally**:
   ```powershell
   npm.cmd run cli -- preview
   ```
5. **Deploy static proofs to Netlify (free tier)**:
   ```powershell
   npx.cmd netlify-cli login
   npm.cmd run cli -- deploy
   ```
6. **Review & send drafts**:
   - Check `outbox/<batch>/` (`.md`, `.json`, `.eml`) or your Gmail Drafts folder (if Gmail OAuth2 is configured in `.env`).
   - After you manually send an email, mark it sent to schedule Day-3 / Day-7 follow-ups:
     ```powershell
     npm.cmd run cli -- mark-sent --id 1
     ```
7. **Daily follow-ups**:
   ```powershell
   npm.cmd run cli -- followups --draft
   ```
8. **Optional Notion Sync**:
   - Copy `.env.example` to `.env`, set `NOTION_API_KEY` and `NOTION_LEADS_DB_ID`, and run:
     ```powershell
     npm.cmd run cli -- sync-notion
     ```

## Commands

| Command | Description |
| :--- | :--- |
| `npm.cmd run cli -- init` | Initialize SQLite DB and verify profile config |
| `npm.cmd run cli -- ingest -i <file>` | Filter, audit sites, find published emails, build proofs, draft emails |
| `npm.cmd run cli -- preview` | Serve `dist/sites/` on `http://127.0.0.1:4173` |
| `npm.cmd run cli -- deploy` | Deploy `dist/sites/` to Netlify |
| `npm.cmd run cli -- mark-sent --id <n>` | Mark lead sent and schedule Day-3 follow-up |
| `npm.cmd run cli -- followups --draft` | Generate due Day-3 / Day-7 follow-up drafts |
| `npm.cmd run cli -- dnc-add --email <e>` | Add email/phone/domain to Do-Not-Contact list |
| `npm.cmd run cli -- sync-notion` | Push local SQLite leads to Notion |
| `npm.cmd run cli -- report` | Print JSON summary of all tracked leads |
| `npm.cmd test` | Run automated pipeline tests |
| `npm.cmd run smoke` | Run Phase 0 smoke test (SQLite, Playwright, PageSpeed, Edge TTS) |
