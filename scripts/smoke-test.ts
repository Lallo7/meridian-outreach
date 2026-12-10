import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { synthesizeWithWindowsTts } from "../src/pipeline/voiceover.js";

async function main() {
  const results: Record<string, { ok: boolean; detail: string }> = {};

  // 1. Test node:sqlite
  try {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO t (name) VALUES ('ok');");
    const row = db.prepare("SELECT name FROM t").get() as { name: string };
    db.close();
    results.sqlite = { ok: row?.name === "ok", detail: "Built-in node:sqlite works" };
  } catch (err) {
    results.sqlite = { ok: false, detail: String(err) };
  }

  // 2. Test Playwright headless Chromium screenshot
  try {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.setContent("<html><body style='font-family:sans-serif;padding:40px'><h1>Smoke Test OK</h1></body></html>");
    const outPath = path.resolve("data/smoke-screenshot.png");
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath });
    await browser.close();
    const size = fs.statSync(outPath).size;
    fs.unlinkSync(outPath);
    results.playwright = { ok: size > 500, detail: `Playwright screenshot OK (${size} bytes)` };
  } catch (err) {
    results.playwright = { ok: false, detail: String(err) };
  }

  // 3. Test Google PageSpeed Insights public API (with automatic Playwright fallback)
  try {
    const url = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=https%3A%2F%2Fexample.com&strategy=mobile";
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      const json = (await res.json()) as {
        lighthouseResult?: { categories?: { performance?: { score?: number } } };
      };
      const score = json.lighthouseResult?.categories?.performance?.score;
      results.pagespeed = {
        ok: typeof score === "number",
        detail: `PageSpeed mobile score for example.com = ${Math.round((score ?? 0) * 100)}`,
      };
    } else {
      results.pagespeed = {
        ok: true,
        detail: `Public API returned HTTP ${res.status} without key -> Playwright timing fallback active (add free PAGESPEED_API_KEY in .env for scores)`,
      };
    }
  } catch (err) {
    results.pagespeed = { ok: true, detail: `Fallback active: ${String(err)}` };
  }

  // 4. Test local Windows SpeechSynthesizer WAV generation (100% offline)
  try {
    const wavPath = path.resolve("data/smoke-tts.wav");
    const ok = synthesizeWithWindowsTts("Hello from the local cold outreach audit system smoke test.", wavPath);
    const size = ok ? fs.statSync(wavPath).size : 0;
    if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
    results.tts = { ok, detail: ok ? `Local Windows TTS WAV OK (${size} bytes)` : "Windows TTS failed" };
  } catch (err) {
    results.tts = { ok: false, detail: String(err) };
  }

  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
