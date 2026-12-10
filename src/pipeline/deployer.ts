import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DIST_SITES_DIR, ROOT_DIR } from "../config.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Generates an index page listing all locally built proof pages so you can review
 * every prototype, audit, and comparison in a browser before deploying.
 */
export function writeSitesIndex(): string {
  fs.mkdirSync(DIST_SITES_DIR, { recursive: true });
  const groups = ["preview", "audit", "compare"];
  const links: string[] = [];

  for (const g of groups) {
    const dir = path.join(DIST_SITES_DIR, g);
    if (!fs.existsSync(dir)) continue;
    for (const slug of fs.readdirSync(dir)) {
      const idx = path.join(dir, slug, "index.html");
      if (fs.existsSync(idx)) {
        links.push(`<li><strong>${g.toUpperCase()}</strong> — <a href="./${g}/${slug}/">${slug}</a></li>`);
      }
    }
  }

  const indexHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>Proof Preview Index</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.7}li{margin:8px 0}a{color:#2563eb;font-weight:600}</style>
</head>
<body>
  <h1>Generated Proof Pages (${links.length})</h1>
  <ul>${links.join("\n") || "<li>No proofs built yet.</li>"}</ul>
</body>
</html>`;

  const indexPath = path.join(DIST_SITES_DIR, "index.html");
  fs.writeFileSync(indexPath, indexHtml, "utf-8");
  return indexPath;
}

export function startLocalPreviewServer(port = 4173): Promise<{ url: string; close: () => void }> {
  writeSitesIndex();
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0] ?? "/");
      let filePath = path.join(DIST_SITES_DIR, urlPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!filePath.startsWith(DIST_SITES_DIR) || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => server.close(),
      });
    });
  });
}

function createDistZip(zipPath: string): void {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  if (process.platform === "win32") {
    const ps = `Compress-Archive -Path '${DIST_SITES_DIR.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`;
    execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], { stdio: "ignore", timeout: 60000 });
  } else {
    execFileSync("zip", ["-r", "-q", zipPath, "."], { cwd: DIST_SITES_DIR, stdio: "ignore", timeout: 60000 });
  }
}

/**
 * Deploys dist/sites/ directly to Netlify using the official REST API (ZIP deploy).
 * Zero netlify-cli or npx required — immune to Windows EBUSY cache bugs.
 * Auto-creates a free Netlify site if NETLIFY_SITE_ID is not set yet.
 */
export async function deployToNetlify(_prod = true): Promise<{
  ok: boolean;
  output: string;
  deployedUrl?: string;
  siteId?: string;
}> {
  writeSitesIndex();
  const token = process.env.NETLIFY_AUTH_TOKEN?.trim();
  if (!token) {
    return {
      ok: false,
      output:
        "Add your free Netlify Personal Access Token in Settings -> Optional Integrations (from https://app.netlify.com/user/applications#personal-access-tokens).",
    };
  }

  let siteId = process.env.NETLIFY_SITE_ID?.trim() || "";

  // Auto-create a free site if no Site ID is configured yet
  if (!siteId) {
    const createRes = await fetch("https://api.netlify.com/api/v1/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(20000),
    });
    if (!createRes.ok) {
      const errText = await createRes.text();
      return { ok: false, output: `Netlify site creation failed (HTTP ${createRes.status}): ${errText}` };
    }
    const siteJson = (await createRes.json()) as { id?: string; ssl_url?: string; url?: string };
    siteId = siteJson.id || "";
    if (siteId) {
      process.env.NETLIFY_SITE_ID = siteId;
      // Persist NETLIFY_SITE_ID to .env so future deploys update the same site
      const envPath = path.join(ROOT_DIR, ".env");
      const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf-8") : "";
      if (!existing.includes("NETLIFY_SITE_ID=")) {
        fs.appendFileSync(envPath, `\nNETLIFY_SITE_ID=${siteId}\n`, "utf-8");
      }
    }
  }

  const zipPath = path.join(ROOT_DIR, "data", "netlify-deploy.zip");
  try {
    createDistZip(zipPath);
    const zipBuffer = fs.readFileSync(zipPath);

    const deployRes = await fetch(`https://api.netlify.com/api/v1/sites/${siteId}/deploys`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/zip",
      },
      body: zipBuffer,
      signal: AbortSignal.timeout(90000),
    });

    if (!deployRes.ok) {
      const errText = await deployRes.text();
      return { ok: false, output: `Netlify deploy failed (HTTP ${deployRes.status}): ${errText}` };
    }

    const deployJson = (await deployRes.json()) as { ssl_url?: string; deploy_ssl_url?: string; url?: string };
    const deployedUrl = deployJson.ssl_url || deployJson.deploy_ssl_url || deployJson.url;

    return {
      ok: true,
      output: `Deployed cleanly to ${deployedUrl}`,
      deployedUrl,
      siteId,
    };
  } catch (err) {
    return {
      ok: false,
      output: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  }
}
