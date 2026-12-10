import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import sharp from "sharp";
import { DIST_SITES_DIR, ROOT_DIR, TEMPLATES_DIR, loadProfile } from "../config.js";
import type { LeadRecord } from "../types.js";
import { renderTemplateBundle } from "./template-renderer.js";
import { loadTemplateRegistry, type TemplateMetadata } from "./template-selector.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json; charset=utf-8",
};

export interface PrototypeQaResult {
  passed: boolean;
  bundleDir: string;
  businessName: string;
  desktopOverflow: boolean;
  mobileOverflow: boolean;
  brokenImages: string[];
  brokenLocalLinks: string[];
  missingTelLink: boolean;
  unreplacedTokens: boolean;
  desktopScreenshot: string;
  mobileScreenshot: string;
  issues: string[];
}

function startStaticFolderServer(rootDir: string): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0] ?? "/");
      let fp = path.join(rootDir, urlPath === "/" ? "index.html" : urlPath);
      if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) {
        fp = path.join(fp, "index.html");
      }
      if (!fp.startsWith(rootDir) || !fs.existsSync(fp)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
      fs.createReadStream(fp).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({ url: `http://127.0.0.1:${port}`, close: () => server.close() });
    });
  });
}

/**
 * Validates a rendered static prototype bundle in real Playwright Chromium
 * (desktop 1440x900 + mobile 390x844) and captures screenshots.
 */
export async function validatePrototypeBundle(
  bundleDir: string,
  expectedBusinessName: string,
  expectPhone = true,
  screenshotOutDir = path.join(bundleDir, ".qa"),
  existingBrowser?: Browser
): Promise<PrototypeQaResult> {
  fs.mkdirSync(screenshotOutDir, { recursive: true });
  const desktopScreenshot = path.join(screenshotOutDir, "desktop.png");
  const mobileScreenshot = path.join(screenshotOutDir, "mobile.png");

  const srv = await startStaticFolderServer(bundleDir);
  const ownsBrowser = !existingBrowser;
  const browser = existingBrowser ?? (await chromium.launch({ headless: true }));

  try {
    // 1. Desktop check
    const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const dPage = await dCtx.newPage();
    await dPage.goto(`${srv.url}/index.html`, { waitUntil: "domcontentloaded", timeout: 15000 });
    await dPage.waitForTimeout(700);
    await dPage.screenshot({ path: desktopScreenshot, fullPage: false });

    const dReport = await dPage.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 10;
      const imgs = Array.from(document.querySelectorAll("img"));
      const brokenImages = imgs
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.getAttribute("src") || "(img)");
      const hasTel = document.querySelectorAll('a[href^="tel:"]').length > 0;
      const bodyText = document.body?.innerText || "";
      const hasUnreplaced = /\{\{[^{}]+\}\}/.test(document.documentElement.innerHTML);
      const localLinks = Array.from(document.querySelectorAll("a[href]"))
        .map((a) => a.getAttribute("href") || "")
        .filter((h) => h && !h.startsWith("http") && !h.startsWith("tel:") && !h.startsWith("mailto:") && !h.startsWith("#"));
      return { overflow, brokenImages, hasTel, bodyText, hasUnreplaced, localLinks };
    });
    await dCtx.close();

    // Check local internal page links exist on disk
    const brokenLocalLinks = dReport.localLinks.filter((href) => {
      const clean = href.split("#")[0]?.split("?")[0] ?? "";
      return clean ? !fs.existsSync(path.join(bundleDir, clean)) : false;
    });

    // 2. Mobile check
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mPage = await mCtx.newPage();
    await mPage.goto(`${srv.url}/index.html`, { waitUntil: "domcontentloaded", timeout: 15000 });
    await mPage.waitForTimeout(700);
    await mPage.screenshot({ path: mobileScreenshot, fullPage: false });
    const mobileOverflow = await mPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 10
    );
    await mCtx.close();

    const issues: string[] = [];
    if (dReport.overflow) issues.push("Desktop horizontal overflow detected");
    if (mobileOverflow) issues.push("Mobile horizontal overflow detected");
    if (dReport.brokenImages.length > 0) issues.push(`Broken images: ${dReport.brokenImages.join(", ")}`);
    if (brokenLocalLinks.length > 0) issues.push(`Broken internal links: ${brokenLocalLinks.join(", ")}`);
    if (expectPhone && !dReport.hasTel) issues.push("Missing clickable tel: link");
    if (dReport.hasUnreplaced) issues.push("Unreplaced Handlebars {{...}} token found");
    if (!dReport.bodyText.toLowerCase().includes(expectedBusinessName.toLowerCase())) {
      issues.push(`Business name "${expectedBusinessName}" not visible in page body`);
    }

    return {
      passed: issues.length === 0,
      bundleDir,
      businessName: expectedBusinessName,
      desktopOverflow: dReport.overflow,
      mobileOverflow,
      brokenImages: dReport.brokenImages,
      brokenLocalLinks,
      missingTelLink: expectPhone && !dReport.hasTel,
      unreplacedTokens: dReport.hasUnreplaced,
      desktopScreenshot,
      mobileScreenshot,
      issues,
    };
  } finally {
    if (ownsBrowser) await browser.close();
    srv.close();
  }
}

/**
 * Generates WebP thumbnails (via Sharp) and builds a local Template Preview Gallery
 * at dist/sites/gallery/index.html so every template in the 20-template library
 * can be visually inspected before use.
 */
export async function buildTemplatePreviewGallery(): Promise<{
  galleryHtmlPath: string;
  templatesCount: number;
  passedCount: number;
}> {
  const registry = loadTemplateRegistry();
  const profile = loadProfile();
  const galleryDir = path.join(DIST_SITES_DIR, "gallery");
  const samplesRoot = path.join(galleryDir, "demos");
  const thumbsDir = path.join(TEMPLATES_DIR, "preview", "registry", "thumbs");
  const galleryThumbsDir = path.join(galleryDir, "thumbs");

  fs.mkdirSync(samplesRoot, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(galleryThumbsDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  let passedCount = 0;

  try {
    const cards: string[] = [];
    for (const tpl of registry) {
      const sampleLead: LeadRecord = {
        id: 0,
        business_name: `${tpl.name} Local Demo`,
        slug: tpl.id,
        niche: tpl.niche[0] ?? tpl.category,
        city: "Guildford",
        country: "UK",
        group_type: "no_site",
        website: "",
        email: "hello@example-local.co.uk",
        email_source: "listing",
        phone: "+44 1483 555 019",
        address: "14 High Street, Guildford GU1 3AA",
        hours: "Mon–Fri 8:00 AM – 6:00 PM",
        services_json: JSON.stringify(tpl.niche.slice(0, 3)),
        review_quotes_json: JSON.stringify(["Prompt, reliable local service with clear communication from start to finish."]),
        rating: 4.9,
        review_count: 64,
        latest_review_date: "1 week ago",
        maps_rank: 1,
        proof_link: "",
        proof_local_dir: "",
        competitor_name: "",
        competitor_website: "",
        visible_problem: "",
        status: "discovered",
        follow_up_count: 0,
        next_action_date: "",
        call_notes: "",
        source_url: "",
        date_checked: "",
        audit_json: "{}",
        notion_page_id: "",
      };

      const demoOut = path.join(samplesRoot, tpl.id);
      renderTemplateBundle(tpl, sampleLead, profile, demoOut);

      const qa = await validatePrototypeBundle(
        demoOut,
        sampleLead.business_name,
        true,
        path.join(demoOut, ".qa"),
        browser
      );
      if (qa.passed) passedCount++;

      // Optimize & resize desktop & mobile screenshots into WebP using Sharp
      const desktopWebp = path.join(thumbsDir, `${tpl.id}-desktop.webp`);
      const mobileWebp = path.join(thumbsDir, `${tpl.id}-mobile.webp`);
      await sharp(qa.desktopScreenshot).resize(720, 450, { fit: "cover", position: "top" }).webp({ quality: 82 }).toFile(desktopWebp);
      await sharp(qa.mobileScreenshot).resize(260, 450, { fit: "cover", position: "top" }).webp({ quality: 82 }).toFile(mobileWebp);
      fs.copyFileSync(desktopWebp, path.join(galleryThumbsDir, `${tpl.id}-desktop.webp`));
      fs.copyFileSync(mobileWebp, path.join(galleryThumbsDir, `${tpl.id}-mobile.webp`));
      fs.rmSync(path.join(demoOut, ".qa"), { recursive: true, force: true });

      cards.push(`
      <article class="tpl-card">
        <div class="shots">
          <img class="desk" src="./thumbs/${tpl.id}-desktop.webp" alt="${tpl.name} desktop preview" loading="lazy" />
          <img class="mob" src="./thumbs/${tpl.id}-mobile.webp" alt="${tpl.name} mobile preview" loading="lazy" />
        </div>
        <div class="meta">
          <div class="row">
            <span class="cat">${tpl.category}</span>
            <span class="badge ${qa.passed ? "ok" : "warn"}">${qa.passed ? "QA PASS" : qa.issues[0] || "WARN"}</span>
          </div>
          <h2>${tpl.name} <small>(${tpl.id})</small></h2>
          <p class="desc">${tpl.style.join(" · ")} · ${tpl.pages.length} page(s) · ${tpl.license}</p>
          <div class="tags">${tpl.niche.slice(0, 4).map((n) => `<span>${n}</span>`).join("")}</div>
          <a class="open-btn" href="./demos/${tpl.id}/index.html" target="_blank">Open Live Demo ↗</a>
        </div>
      </article>`);
    }

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Meridian Template Gallery (${registry.length} MIT Templates)</title>
  <style>
    :root { --bg:#070c18; --panel:#0f172a; --border:rgba(148,163,184,0.18); --text:#f1f5f9; --muted:#94a3b8; --accent:#0a84ff; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); padding:32px 24px 64px; }
    .head { max-width:1320px; margin:0 auto 28px; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:12px; border-bottom:1px solid var(--border); padding-bottom:18px; }
    .head h1 { font-size:26px; font-weight:800; }
    .head p { color:var(--muted); font-size:14px; margin-top:4px; }
    .grid { max-width:1320px; margin:0 auto; display:grid; grid-template-columns:repeat(auto-fill,minmax(360px,1fr)); gap:20px; }
    .tpl-card { background:var(--panel); border:1px solid var(--border); border-radius:16px; overflow:hidden; display:flex; flex-direction:column; }
    .shots { display:grid; grid-template-columns:1fr 92px; gap:8px; padding:12px 12px 0; background:#091020; }
    .shots img { width:100%; height:170px; object-fit:cover; object-position:top; border-radius:8px 8px 0 0; border:1px solid var(--border); }
    .meta { padding:16px; display:flex; flex-direction:column; gap:8px; flex:1; }
    .row { display:flex; justify-content:space-between; align-items:center; }
    .cat { font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.06em; color:#60a5fa; }
    .badge { font-size:10.5px; font-weight:700; padding:2px 8px; border-radius:999px; }
    .badge.ok { background:rgba(48,209,88,0.16); color:#86efac; }
    .badge.warn { background:rgba(255,159,10,0.18); color:#fcd34d; }
    h2 { font-size:17px; }
    h2 small { color:var(--muted); font-weight:500; font-size:12px; }
    .desc { font-size:12.5px; color:var(--muted); }
    .tags { display:flex; flex-wrap:wrap; gap:6px; margin-top:2px; }
    .tags span { font-size:11px; padding:2px 8px; border-radius:999px; background:#16213a; color:#cbd5e1; }
    .open-btn { margin-top:auto; display:inline-block; text-align:center; background:var(--accent); color:#fff; text-decoration:none; font-weight:600; font-size:13px; padding:9px 14px; border-radius:10px; }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <h1>Template Preview Gallery (${registry.length} Prebuilt Websites)</h1>
      <p>MIT-licensed multi-page &amp; responsive templates · ${passedCount}/${registry.length} passed automated Playwright desktop/mobile QA</p>
    </div>
    <a class="open-btn" href="/">← Back to Dashboard</a>
  </div>
  <div class="grid">${cards.join("\n")}</div>
</body>
</html>`;

    const galleryHtmlPath = path.join(galleryDir, "index.html");
    fs.writeFileSync(galleryHtmlPath, html, "utf-8");
    return { galleryHtmlPath, templatesCount: registry.length, passedCount };
  } finally {
    await browser.close();
  }
}
