---
name: prospect
description: Run Lallo's local-first cold outreach pipeline for a niche, country, and small city: browse Google Maps, filter and audit leads, generate custom static proofs (preview/audit+voiceover/comparison), create reviewable Gmail drafts, and log everything in SQLite (with optional Notion sync).
---

# `/prospect <niche> <country> <city>`

Run one complete, zero-budget local cold outreach batch for small-city SMBs.

## Hard Rules (Never Violate)
- **Markets**: USA, UK, Western Europe, Qatar, UAE — small cities only (skip China/Russia and mega-metros).
- **Human-paced Maps browsing**: Use the built-in `browser` subagent to read up to ~40 listings gently. Never bulk-scrape or bypass CAPTCHAs.
- **No guessed emails**: Only use published emails from the listing, own website, or own social page. Leads without a published email are logged as `phone_only`.
- **Never auto-send**: Always create drafts in `outbox/` and Gmail Drafts (if configured). Lallo reviews and sends every email.
- **Compliance**: Every email must include sender identity + `"Not interested? Reply 'no' and I won't contact you again."`, stay under 120 words, have a 4–7 word subject, and mention zero invented facts or prices.

## Step-by-Step Execution

1. **Parse inputs**: `<niche>`, `<country>`, `<city>` and create a run folder `runs/<yyyy-mm-dd>-<niche>-<city>/`.
2. **Discover leads via `browser` subagent** (pass `Model: "flash"`):
   - Open `https://www.google.com/maps`, dismiss consent if shown, search `<niche> in <city>, <country>`.
   - Scroll gently and collect up to ~40 listings with:
     `business_name`, `niche`, `city`, `country`, `address`, `phone`, `website`, `rating`, `review_count`, `latest_review_date`, `hours`, `services`, `review_quotes` (1–3 short real quotes), `source_url`, `maps_rank`, `is_closed`.
   - Save the JSON array to `runs/<run-id>/raw-leads.json`.
3. **Run the local pipeline CLI**:
   ```powershell
   npm.cmd run cli -- ingest --input "runs/<run-id>/raw-leads.json" --batch "<run-id>"
   ```
   This automatically:
   - Filters closed businesses, chains/franchises, duplicates, DNC matches, and businesses inactive >6 months.
   - Audits every website with Playwright (desktop/mobile PNGs, HTTPS, mobile viewport, `tel:`, CTA, broken assets) + PageSpeed API.
   - Finds published emails politely via `cheerio` (no guessing).
   - Sorts into `no_site`, `weak_site`, or `decent_site`.
   - Builds all static proofs into `dist/sites/` (including Edge Neural TTS MP3 voiceovers for weak sites).
   - Writes rule-validated drafts to `outbox/<run-id>/` and pushes Gmail Drafts if OAuth is configured.
4. **Optional VIP Framer Auto-Finder & Auto-Cloner (for top `no_site` leads)**:
   - Check `config/framer-templates.json` for `<niche>`.
   - If missing, delegate to the `browser` subagent (`Model: "flash"`) to open `https://www.framer.com/marketplace/templates/`, filter to **Free**, search `<niche>` (or local service / trades / agency), copy the best template's Remix URL, and save it via:
     ```powershell
     npm.cmd run cli -- framer-template --niche "<niche>" --url "<remix-url>"
     ```
   - For VIP `no_site` leads (Score 85+), delegate to the `browser` subagent to open the Remix URL in the user's logged-in Framer session (pausing for login if needed), replace business name, city, phone, address, services, and real review quotes, add `"Concept preview made for <business>"`, publish to `*.framer.website`, and attach the live URL via:
     ```powershell
     npm.cmd run cli -- framer-link --id <leadId> --url "<published-framer-url>"
     ```
5. **Optional visual preview & Netlify deploy**:
   - Preview locally: `npm.cmd run cli -- dashboard`
   - Deploy to Netlify: `npm.cmd run cli -- deploy`
6. **Optional Notion sync**:
   - `npm.cmd run cli -- sync-notion`
7. **Report summary to Lallo**:
   - Total listings found, qualified count, breakdown per group (`no_site` / `weak_site` / `decent_site`), drafts ready, `phone_only` leads for calling, and links to `outbox/<run-id>/`.
