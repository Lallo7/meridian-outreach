import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DIST_SITES_DIR, OUTBOX_DIR, ROOT_DIR, addDaysIso, loadProfile, todayIso } from "../config.js";
import { OutreachRepository } from "../db/repository.js";
import { openDatabase } from "../db/schema.js";
import { deployToNetlify, writeSitesIndex } from "../pipeline/deployer.js";
import { generateEmailForLead } from "../pipeline/email-generator.js";
import { saveDraft } from "../pipeline/gmail-drafter.js";
import { checkOllamaHealth, generateAiPersonalizedEmail, generateCallPrepScript } from "../pipeline/local-ai.js";
import { runFullProspecting } from "../pipeline/runner.js";
import { computeOpportunityScore } from "../pipeline/scoring.js";
import { buildProofForLead } from "../pipeline/proof-builder.js";
import { STUDIO_VOICES, buildAuditVoiceScript, synthesizeStudioVoice } from "../pipeline/voiceover.js";
import { checkGmailRepliesAndOptOuts, pushDraftsToGmail } from "../pipeline/gmail-sync.js";
import { syncLeadsToNotion } from "../sync/notion.js";
import type { LeadStatus, ProfileConfig } from "../types.js";
import { getGlobalCities, getWorldVectors, reverseLookupCity, searchGlobalCities } from "./geo.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};

const ENV_KEYS = [
  "PAGESPEED_API_KEY",
  "ELEVENLABS_API_KEY",
  "NETLIFY_AUTH_TOKEN",
  "NETLIFY_SITE_ID",
  "NOTION_API_KEY",
  "NOTION_LEADS_DB_ID",
  "NOTION_DNC_DB_ID",
  "OLLAMA_MODEL",
] as const;

interface ActiveRunState {
  running: boolean;
  label: string;
  city?: string;
  country?: string;
  niche?: string;
  logs: string[];
  summary: unknown;
  error: string | null;
}

const activeRun: ActiveRunState = {
  running: false,
  label: "",
  logs: [],
  summary: null,
  error: null,
};

interface QueueItem {
  id: number;
  niche: string;
  city: string;
  country: string;
  lat?: number;
  lon?: number;
  limit: number;
  useLocalAi: boolean;
  aiModel?: string;
  status: "queued" | "running" | "cooldown" | "done" | "skipped" | "error" | "cancelled";
  reason?: string;
}

const campaignQueue: QueueItem[] = [];
const queueState = {
  working: false,
  paused: false,
  cancelRequested: false,
  cooldownUntil: 0,
  nextId: 1,
};

const PRESET_NICHES = ["plumber", "roofer", "dentist", "hvac", "salon", "restaurant", "auto repair", "landscaping"];
const cityCoordCache = new Map<string, { lat: number; lon: number } | null>();

function resolveCoordsForCity(city: string, country: string): { lat: number; lon: number } | null {
  const key = `${city.toLowerCase()}|${country.toLowerCase()}`;
  if (cityCoordCache.has(key)) return cityCoordCache.get(key) ?? null;
  const cn = country.trim().toLowerCase();
  const cLower = city.trim().toLowerCase();
  const all = getGlobalCities();
  let found: { lat: number; lon: number } | null = null;
  for (let i = 0; i < all.length; i++) {
    const item = all[i]!;
    if (item.name.toLowerCase() === cLower && (!cn || item.country.toLowerCase() === cn || item.iso2.toLowerCase() === cn)) {
      found = { lat: item.lat, lon: item.lon };
      break;
    }
  }
  if (!found) {
    const matches = searchGlobalCities(city, 1);
    if (matches[0]) found = { lat: matches[0].lat, lon: matches[0].lon };
  }
  cityCoordCache.set(key, found);
  return found;
}

function getCityIntel(city: string, niche?: string) {
  const db = openDatabase();
  const repo = new OutreachRepository(db);
  try {
    const cLow = city.trim().toLowerCase();
    const nLow = (niche ?? "").trim().toLowerCase();
    const leads = repo.listLeads().filter((l) => l.city.trim().toLowerCase() === cLow);
    const cutoff = new Date(Date.now() - 14 * 86400 * 1000).toISOString().slice(0, 10);
    const scannedNiches = Array.from(new Set(leads.map((l) => l.niche.trim()).filter(Boolean)));
    const scannedRecently = Boolean(
      nLow && leads.some((l) => l.niche.trim().toLowerCase() === nLow && (l.date_checked || "") >= cutoff)
    );
    const untouchedNiches = PRESET_NICHES.filter(
      (p) => !scannedNiches.some((s) => s.toLowerCase() === p)
    );
    return {
      city,
      total: leads.length,
      no_site: leads.filter((l) => l.group_type === "no_site").length,
      weak_site: leads.filter((l) => l.group_type === "weak_site").length,
      decent_site: leads.filter((l) => l.group_type === "decent_site").length,
      drafted: leads.filter((l) => l.status === "drafted").length,
      phone_only: leads.filter((l) => l.status === "phone_only").length,
      scannedNiches,
      untouchedNiches,
      scannedRecently,
    };
  } finally {
    db.close();
  }
}

async function runSingleProspectJob(opts: {
  niche: string;
  city: string;
  country: string;
  limit: number;
  useLocalAi: boolean;
  aiModel?: string;
}): Promise<unknown> {
  activeRun.running = true;
  activeRun.city = opts.city;
  activeRun.country = opts.country;
  activeRun.niche = opts.niche;
  activeRun.label = `${opts.niche} in ${opts.city}, ${opts.country}`;
  activeRun.logs = [`Starting local prospecting run: ${activeRun.label} (limit ${opts.limit}, AI: ${opts.useLocalAi ? opts.aiModel || "auto" : "off"})`];
  activeRun.summary = null;
  activeRun.error = null;
  pushServerLog("info", "prospect", `Started run: ${activeRun.label}`, { limit: opts.limit, ai: opts.useLocalAi ? opts.aiModel || "auto" : "off" });

  try {
    const summary = await runFullProspecting({
      niche: opts.niche,
      city: opts.city,
      country: opts.country,
      limit: opts.limit,
      useLocalAi: opts.useLocalAi,
      aiModel: opts.aiModel,
      onProgress: (msg) => {
        activeRun.logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
        if (activeRun.logs.length > 200) activeRun.logs.shift();
        pushServerLog("info", "prospect", msg);
      },
    });
    activeRun.summary = summary;
    const doneMsg = `DONE! Qualified: ${summary.qualified}, Drafts: ${summary.draftsReady} (AI: ${summary.aiDraftsUsed}), Phone-only: ${summary.phoneOnly}`;
    activeRun.logs.push(doneMsg);
    pushServerLog("info", "prospect", doneMsg);
    return summary;
  } catch (err) {
    activeRun.error = err instanceof Error ? err.message : String(err);
    activeRun.logs.push(`ERROR: ${activeRun.error}`);
    pushServerLog("error", "prospect", `Run failed: ${activeRun.error}`);
    throw err;
  } finally {
    activeRun.running = false;
  }
}

async function sleepWithCancel(ms: number): Promise<boolean> {
  const step = 400;
  let elapsed = 0;
  while (elapsed < ms) {
    if (queueState.cancelRequested) return false;
    while (queueState.paused) {
      if (queueState.cancelRequested) return false;
      await new Promise((r) => setTimeout(r, step));
    }
    await new Promise((r) => setTimeout(r, step));
    elapsed += step;
  }
  return true;
}

async function processCampaignQueue(): Promise<void> {
  if (queueState.working) return;
  queueState.working = true;
  queueState.cancelRequested = false;

  try {
    let completedInBatch = 0;
    while (true) {
      if (queueState.cancelRequested) break;
      while (queueState.paused && !queueState.cancelRequested) {
        await new Promise((r) => setTimeout(r, 400));
      }
      if (queueState.cancelRequested) break;

      const next = campaignQueue.find((q) => q.status === "queued");
      if (!next) break;

      // Enforce 15-30s random cooldown between sequential runs
      if (completedInBatch > 0) {
        const waitMs = 15000 + Math.floor(Math.random() * 15000);
        next.status = "cooldown";
        queueState.cooldownUntil = Date.now() + waitMs;
        pushServerLog("info", "prospect", `Safety cooldown ${Math.round(waitMs / 1000)}s before ${next.city} (${next.niche})`);
        const ok = await sleepWithCancel(waitMs);
        queueState.cooldownUntil = 0;
        if (!ok) {
          next.status = "cancelled";
          break;
        }
      }

      if (activeRun.running) {
        await sleepWithCancel(1000);
        continue;
      }

      next.status = "running";
      try {
        await runSingleProspectJob(next);
        next.status = "done";
        completedInBatch++;
      } catch (err) {
        next.status = "error";
        next.reason = err instanceof Error ? err.message : String(err);
      }
    }

    if (queueState.cancelRequested) {
      for (const item of campaignQueue) {
        if (item.status === "queued" || item.status === "cooldown") item.status = "cancelled";
      }
      queueState.cooldownUntil = 0;
      pushServerLog("warn", "prospect", "Campaign queue cancelled by user");
    }
  } finally {
    queueState.working = false;
    queueState.cancelRequested = false;
  }
}

type LogLevel = "info" | "warn" | "error";
type LogSource = "http" | "prospect" | "ops" | "server";

interface ServerLogEntry {
  id: number;
  ts: string;
  level: LogLevel;
  source: LogSource;
  message: string;
  meta?: Record<string, unknown>;
}

const SERVER_LOGS: ServerLogEntry[] = [];
let nextServerLogId = 1;

function pushServerLog(level: LogLevel, source: LogSource, message: string, meta?: Record<string, unknown>): void {
  SERVER_LOGS.unshift({
    id: nextServerLogId++,
    ts: new Date().toISOString(),
    level,
    source,
    message,
    meta,
  });
  if (SERVER_LOGS.length > 300) SERVER_LOGS.pop();
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

let cachedWinSchedule: { value: boolean; ts: number } | null = null;

function checkWindowsScheduleInstalledAsync(): Promise<boolean> {
  if (process.platform !== "win32") return Promise.resolve(false);
  if (cachedWinSchedule && Date.now() - cachedWinSchedule.ts < 60000) {
    return Promise.resolve(cachedWinSchedule.value);
  }
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", "Get-ScheduledTask -TaskName 'ColdOutreachDailyFollowups' -ErrorAction Stop | Out-Null"],
      { timeout: 4000 },
      (err) => {
        const val = !err;
        cachedWinSchedule = { value: val, ts: Date.now() };
        resolve(val);
      }
    );
  });
}

async function getConnectionsStatus() {
  const ai = await checkOllamaHealth();
  const envMap = readEnvFileMap();
  const framer = readFramerTemplates();
  const framerCount = Object.values(framer).filter((v) => Boolean(v && v.trim())).length;
  const gmailCreds = fs.existsSync(path.join(ROOT_DIR, "credentials.json"));
  const gmailToken = fs.existsSync(path.join(ROOT_DIR, "token.json"));
  const netlifyConfigured = Boolean(envMap.NETLIFY_AUTH_TOKEN || process.env.NETLIFY_AUTH_TOKEN || envMap.NETLIFY_SITE_ID);
  const notionConfigured = Boolean((envMap.NOTION_API_KEY || process.env.NOTION_API_KEY) && (envMap.NOTION_LEADS_DB_ID || process.env.NOTION_LEADS_DB_ID));
  const pagespeedKey = Boolean(envMap.PAGESPEED_API_KEY || process.env.PAGESPEED_API_KEY);
  const elevenKey = Boolean(envMap.ELEVENLABS_API_KEY || process.env.ELEVENLABS_API_KEY);
  const winSchedule = await checkWindowsScheduleInstalledAsync();

  return {
    sqlite: { state: "connected", label: "SQLite Local DB", detail: "data/outreach.db active" },
    ollama: {
      state: ai.available ? "connected" : "offline",
      label: "Ollama Local AI",
      detail: ai.available ? `${ai.models.length} models (${ai.activeModel})` : "Start Ollama for local AI copy",
    },
    framer: {
      state: framerCount > 0 ? "connected" : "optional",
      label: "Framer Templates",
      detail: framerCount > 0 ? `${framerCount} niche remix link(s) saved` : "Add remix links in Settings",
    },
    netlify: {
      state: netlifyConfigured ? "connected" : "optional",
      label: "Netlify Hosting",
      detail: netlifyConfigured ? "Configured for 1-click deploy" : "Run npx netlify-cli login or add token",
    },
    gmail: {
      state: gmailCreds && gmailToken ? "connected" : "optional",
      label: "Gmail API Drafts",
      detail: gmailCreds && gmailToken ? "OAuth ready (draft-only)" : "Using Local Outbox + Mail App",
    },
    notion: {
      state: notionConfigured ? "connected" : "optional",
      label: "Notion CRM Sync",
      detail: notionConfigured ? "Connected to Notion DB" : "Optional — SQLite active",
    },
    tts: {
      state: "connected",
      label: "Voice Studio (Neural)",
      detail: elevenKey ? "ElevenLabs + Kokoro-82M Neural" : "Kokoro-82M Local Neural (Free)",
    },
    pagespeed: {
      state: pagespeedKey ? "connected" : "optional",
      label: "Speed Auditing",
      detail: pagespeedKey ? "Google PageSpeed API Key" : "Local Playwright Estimator",
    },
    schedule: {
      state: winSchedule ? "connected" : "optional",
      label: "Daily Follow-Up Job",
      detail: winSchedule ? "Windows Task Scheduler active" : "Not installed yet (0 tokens)",
    },
  };
}

function readFramerTemplates(): Record<string, string> {
  const p = path.join(ROOT_DIR, "config", "framer-templates.json");
  if (!fs.existsSync(p)) return {};
  try {
    return JSON.parse(fs.readFileSync(p, "utf-8")) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeFramerTemplates(map: Record<string, string>): void {
  const p = path.join(ROOT_DIR, "config", "framer-templates.json");
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(map, null, 2) + "\n", "utf-8");
}

function readEnvFileMap(): Record<string, string> {
  const envPath = path.join(ROOT_DIR, ".env");
  const out: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return out;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim();
    out[k] = v;
  }
  return out;
}

function writeEnvUpdates(updates: Record<string, string>): void {
  const envPath = path.join(ROOT_DIR, ".env");
  const current = readEnvFileMap();
  for (const [k, v] of Object.entries(updates)) {
    if (!(ENV_KEYS as readonly string[]).includes(k)) continue;
    if (v === "__KEEP__") continue;
    current[k] = v.trim();
    process.env[k] = v.trim();
  }
  const lines = Object.entries(current).map(([k, v]) => `${k}=${v}`);
  fs.writeFileSync(envPath, lines.join("\n") + "\n", "utf-8");
}

function listOutboxDrafts(): Array<{
  batch: string;
  file: string;
  leadId: number;
  business: string;
  to: string;
  subject: string;
  body: string;
  step: string;
  wordCount: number;
  proofLink: string;
}> {
  if (!fs.existsSync(OUTBOX_DIR)) return [];
  const results: Array<{
    batch: string;
    file: string;
    leadId: number;
    business: string;
    to: string;
    subject: string;
    body: string;
    step: string;
    wordCount: number;
    proofLink: string;
  }> = [];

  for (const batch of fs.readdirSync(OUTBOX_DIR).sort().reverse()) {
    const batchDir = path.join(OUTBOX_DIR, batch);
    if (!fs.statSync(batchDir).isDirectory()) continue;
    for (const file of fs.readdirSync(batchDir).filter((f) => f.endsWith(".json"))) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(batchDir, file), "utf-8"));
        results.push({
          batch,
          file,
          leadId: parsed.leadId,
          business: parsed.business,
          to: parsed.email?.to ?? "",
          subject: parsed.email?.subject ?? "",
          body: parsed.email?.body ?? "",
          step: parsed.email?.step ?? "initial",
          wordCount: parsed.email?.wordCount ?? 0,
          proofLink: parsed.email?.proofLink ?? "",
        });
      } catch {
        // skip malformed file
      }
    }
  }
  return results;
}

export function startDashboardServer(port = 4173): Promise<{ url: string; close: () => void }> {
  writeSitesIndex();
  const uiPath = path.resolve(process.cwd(), "src", "dashboard", "index.html");

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const reqStart = Date.now();
      const reqUrl = req.url || "/";
      const reqMethod = req.method || "GET";
      res.on("finish", () => {
        const cleanPath = reqUrl.split("?")[0] || "/";
        if (cleanPath === "/api/logs") return;
        const durationMs = Date.now() - reqStart;
        if (cleanPath.startsWith("/api/") || res.statusCode >= 400) {
          const lvl: LogLevel = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
          pushServerLog(lvl, "http", `${reqMethod} ${cleanPath} -> ${res.statusCode} (${durationMs}ms)`, {
            method: reqMethod,
            path: cleanPath,
            status: res.statusCode,
            durationMs,
          });
        }
      });

      try {
        const parsedUrl = new URL(reqUrl, `http://127.0.0.1:${port}`);
        const pathname = decodeURIComponent(parsedUrl.pathname);
        const method = reqMethod;

        if (method === "GET" && pathname.startsWith("/vendor/three/")) {
          const rel = path.basename(pathname);
          const allowed = new Set(["three.module.js", "three.core.js"]);
          if (!allowed.has(rel)) {
            res.writeHead(404);
            res.end("Not found");
            return;
          }
          const vendorPath = path.join(ROOT_DIR, "node_modules", "three", "build", rel);
          if (fs.existsSync(vendorPath)) {
            res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=86400" });
            fs.createReadStream(vendorPath).pipe(res);
            return;
          }
        }

        if (method === "GET" && pathname === "/api/geo/world") {
          sendJson(res, 200, getWorldVectors());
          return;
        }

        if (method === "GET" && pathname === "/api/geo/search") {
          const q = parsedUrl.searchParams.get("q") || "";
          sendJson(res, 200, { cities: searchGlobalCities(q, 14) });
          return;
        }

        if (method === "GET" && pathname === "/api/geo/reverse") {
          const lat = Number(parsedUrl.searchParams.get("lat"));
          const lon = Number(parsedUrl.searchParams.get("lon"));
          const niche = parsedUrl.searchParams.get("niche") || undefined;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            sendJson(res, 400, { error: "lat and lon must be finite numbers." });
            return;
          }
          const nearest = reverseLookupCity(lat, lon);
          if (!nearest) {
            sendJson(res, 404, { error: "No nearby city found." });
            return;
          }
          sendJson(res, 200, {
            ...nearest,
            intel: getCityIntel(nearest.city, niche),
          });
          return;
        }

        if (method === "GET" && pathname === "/api/geo/city-intel") {
          const city = parsedUrl.searchParams.get("city") || "";
          const niche = parsedUrl.searchParams.get("niche") || undefined;
          if (!city) {
            sendJson(res, 400, { error: "city is required." });
            return;
          }
          sendJson(res, 200, getCityIntel(city, niche));
          return;
        }

        if (method === "GET" && pathname === "/api/logs") {
          sendJson(res, 200, {
            ok: true,
            serverLogs: SERVER_LOGS,
            activeRunRunning: activeRun.running,
            serverUptimeSec: Math.floor(process.uptime()),
          });
          return;
        }

        if (method === "POST" && pathname === "/api/logs/clear") {
          SERVER_LOGS.length = 0;
          pushServerLog("info", "server", "Server log buffer cleared by user");
          sendJson(res, 200, { ok: true });
          return;
        }

        if (method === "GET" && (pathname === "/" || pathname === "/dashboard")) {
          const html = fs.readFileSync(uiPath, "utf-8");
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(html);
          return;
        }

        if (method === "GET" && pathname === "/api/ai/status") {
          const ai = await checkOllamaHealth();
          sendJson(res, 200, ai);
          return;
        }

        if (method === "GET" && pathname === "/api/voice/catalog") {
          const profile = loadProfile();
          sendJson(res, 200, {
            voices: STUDIO_VOICES,
            defaultVoice: profile.ttsVoice || "bm_george",
            elevenLabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
          });
          return;
        }

        if (method === "POST" && pathname === "/api/voice/sample") {
          const body = await readJsonBody(req);
          const voiceId = String(body.voiceId ?? "bm_george").trim();
          const voiceMeta = STUDIO_VOICES.find((v) => v.id === voiceId) ?? STUDIO_VOICES[0]!;
          const sampleDir = path.join(DIST_SITES_DIR, ".voice-samples");
          const cachedWav = path.join(sampleDir, `${voiceMeta.id}.wav`);
          if (fs.existsSync(cachedWav) && fs.statSync(cachedWav).size > 2000) {
            sendJson(res, 200, { ok: true, provider: "kokoro-neural (cached)", audioUrl: `/.voice-samples/${voiceMeta.id}.wav` });
            return;
          }
          const sampleLine = `Hi, I am ${voiceMeta.name}. I took a quick look at your local business website and recorded this short visual audit for you.`;
          const resSample = await synthesizeStudioVoice({
            script: sampleLine,
            outDir: sampleDir,
            baseName: voiceMeta.id,
            voiceId: voiceMeta.id,
            speed: 1.0,
          });
          sendJson(res, resSample.generated ? 200 : 500, {
            ok: resSample.generated,
            provider: resSample.provider,
            audioUrl: resSample.fileName ? `/.voice-samples/${resSample.fileName}?t=${Date.now()}` : null,
          });
          return;
        }

        if (method === "POST" && pathname === "/api/voice/preview") {
          const body = await readJsonBody(req);
          const script = String(body.script ?? "").trim();
          const voiceId = String(body.voiceId ?? loadProfile().ttsVoice ?? "bm_george").trim();
          const speed = Math.min(Math.max(Number(body.speed ?? 1.0), 0.8), 1.25);
          if (!script) {
            sendJson(res, 400, { error: "Script text is required." });
            return;
          }
          const previewDir = path.join(DIST_SITES_DIR, ".voice-preview");
          const result = await synthesizeStudioVoice({
            script,
            outDir: previewDir,
            baseName: "preview",
            voiceId,
            speed,
          });
          sendJson(res, result.generated ? 200 : 500, {
            ok: result.generated,
            provider: result.provider,
            audioUrl: result.fileName ? `/.voice-preview/${result.fileName}?t=${Date.now()}` : null,
          });
          return;
        }

        if (method === "POST" && pathname === "/api/voice/regenerate") {
          const body = await readJsonBody(req);
          const voiceId = String(body.voiceId ?? loadProfile().ttsVoice ?? "bm_george").trim();
          const speed = Math.min(Math.max(Number(body.speed ?? 1.0), 0.8), 1.25);
          const leadId = body.leadId ? Number(body.leadId) : null;
          const customScript = typeof body.script === "string" && body.script.trim() ? body.script.trim() : null;

          const db = openDatabase();
          const repo = new OutreachRepository(db);
          try {
            const profile = loadProfile();
            const targets = leadId
              ? [repo.getLeadById(leadId)].filter((l): l is NonNullable<typeof l> => Boolean(l))
              : repo.listLeads({ group: "weak_site" });

            let regenerated = 0;
            let lastProvider = "none";
            for (const lead of targets) {
              const outDir = lead.proof_local_dir || path.join(DIST_SITES_DIR, "audit", lead.slug);
              const audit = lead.audit_json ? JSON.parse(lead.audit_json) : { topProblems: [], mobilePageSpeed: null };
              const script = customScript && targets.length === 1 ? customScript : buildAuditVoiceScript(lead, audit, profile);
              const resVoice = await synthesizeStudioVoice({
                script,
                outDir,
                baseName: "audit",
                voiceId,
                speed,
              });
              if (resVoice.generated) {
                fs.writeFileSync(path.join(outDir, "voice-script.txt"), script, "utf-8");
                regenerated++;
                lastProvider = resVoice.provider;
              }
            }
            sendJson(res, 200, { ok: true, regenerated, provider: lastProvider });
          } finally {
            db.close();
          }
          return;
        }

        if (method === "GET" && pathname === "/api/settings") {
          const profile = loadProfile();
          const envMap = readEnvFileMap();
          const integrations: Record<string, { configured: boolean; preview: string }> = {};
          for (const key of ENV_KEYS) {
            const val = envMap[key] || process.env[key] || "";
            integrations[key] = {
              configured: Boolean(val),
              preview: val ? (key.includes("KEY") || key.includes("TOKEN") ? "••••" + val.slice(-4) : val) : "",
            };
          }
          const gmailCreds = fs.existsSync(path.join(ROOT_DIR, "credentials.json"));
          const gmailToken = fs.existsSync(path.join(ROOT_DIR, "token.json"));
          sendJson(res, 200, {
            profile,
            integrations,
            framerTemplates: readFramerTemplates(),
            gmailReady: gmailCreds && gmailToken,
          });
          return;
        }

        if (method === "POST" && pathname === "/api/settings") {
          const body = await readJsonBody(req);
          if (body.framerTemplates && typeof body.framerTemplates === "object") {
            writeFramerTemplates(body.framerTemplates as Record<string, string>);
          }
          if (body.profile && typeof body.profile === "object") {
            const current = loadProfile();
            const p = body.profile as Partial<ProfileConfig>;
            const next: ProfileConfig = {
              senderName: String(p.senderName ?? current.senderName).trim() || current.senderName,
              businessName: String(p.businessName ?? current.businessName).trim() || current.businessName,
              senderEmail: String(p.senderEmail ?? current.senderEmail).trim() || current.senderEmail,
              bookingUrl: String(p.bookingUrl ?? current.bookingUrl).trim(),
              proofBaseUrl: String(p.proofBaseUrl ?? current.proofBaseUrl).trim() || current.proofBaseUrl,
              ttsVoice: String(p.ttsVoice ?? current.ttsVoice).trim() || current.ttsVoice,
              mentionPrice: Boolean(p.mentionPrice ?? current.mentionPrice),
              optOutLine: String(p.optOutLine ?? current.optOutLine).trim() || current.optOutLine,
              followUpDays: Array.isArray(p.followUpDays)
                ? p.followUpDays.map(Number).filter((n) => Number.isFinite(n) && n > 0)
                : current.followUpDays,
            };
            fs.mkdirSync(path.join(ROOT_DIR, "config"), { recursive: true });
            fs.writeFileSync(path.join(ROOT_DIR, "config", "profile.json"), JSON.stringify(next, null, 2) + "\n", "utf-8");
          }
          if (body.env && typeof body.env === "object") {
            writeEnvUpdates(body.env as Record<string, string>);
          }
          sendJson(res, 200, { ok: true });
          return;
        }

        if (method === "POST" && pathname === "/api/schedule/windows") {
          const body = await readJsonBody(req);
          const uninstall = Boolean(body.uninstall);
          const time = String(body.time ?? "09:00").trim();
          if (!/^\d{2}:\d{2}$/.test(time)) {
            sendJson(res, 400, { error: "Time must be HH:MM (e.g. 09:00)" });
            return;
          }
          const scriptPath = path.join(ROOT_DIR, "scripts", "install-windows-schedule.ps1");
          const args = ["-ExecutionPolicy", "Bypass", "-File", scriptPath];
          if (uninstall) args.push("-Uninstall");
          else args.push("-Time", time);

          try {
            const output = execFileSync("powershell.exe", args, { encoding: "utf-8", timeout: 15000 });
            sendJson(res, 200, { ok: true, output: output.trim() });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        if (method === "POST" && pathname === "/api/drafts/save") {
          const body = await readJsonBody(req);
          const batch = path.basename(String(body.batch ?? ""));
          const file = path.basename(String(body.file ?? ""));
          const subject = String(body.subject ?? "").trim();
          const emailBody = String(body.body ?? "").trim();
          if (!batch || !file || !file.endsWith(".json")) {
            sendJson(res, 400, { error: "Invalid draft reference." });
            return;
          }
          const jsonPath = path.join(OUTBOX_DIR, batch, file);
          if (!fs.existsSync(jsonPath)) {
            sendJson(res, 404, { error: "Draft file not found." });
            return;
          }
          const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
          const wordCount = emailBody.split(/\s+/).filter(Boolean).length;
          parsed.email.subject = subject;
          parsed.email.body = emailBody;
          parsed.email.wordCount = wordCount;
          fs.writeFileSync(jsonPath, JSON.stringify(parsed, null, 2), "utf-8");

          const base = file.replace(/\.json$/, "");
          const profile = loadProfile();
          const mdPath = path.join(OUTBOX_DIR, batch, `${base}.md`);
          const emlPath = path.join(OUTBOX_DIR, batch, `${base}.eml`);
          fs.writeFileSync(
            mdPath,
            `# Draft: ${parsed.business} (${parsed.email.step})\n\n- **To:** ${parsed.email.to}\n- **Subject:** ${subject}\n- **Words:** ${wordCount}\n\n---\n\n${emailBody}\n`,
            "utf-8"
          );
          fs.writeFileSync(
            emlPath,
            `From: ${profile.senderName} <${profile.senderEmail}>\r\nTo: ${parsed.email.to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset="UTF-8"\r\nMIME-Version: 1.0\r\n\r\n${emailBody}`,
            "utf-8"
          );
          sendJson(res, 200, { ok: true, wordCount });
          return;
        }

        if (method === "GET" && pathname === "/api/runs/status") {
          const cooldownRemainingSec =
            queueState.cooldownUntil > Date.now()
              ? Math.ceil((queueState.cooldownUntil - Date.now()) / 1000)
              : 0;
          sendJson(res, 200, {
            ...activeRun,
            campaignQueue,
            queuePaused: queueState.paused,
            queueWorking: queueState.working,
            cooldownRemainingSec,
          });
          return;
        }

        if (method === "POST" && pathname === "/api/queue/enqueue") {
          const body = await readJsonBody(req);
          const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [body];
          const force = body.force === true;
          const added: QueueItem[] = [];

          for (const raw of rawItems) {
            const niche = String(raw.niche ?? "").trim();
            const city = String(raw.city ?? "").trim();
            const country = String(raw.country ?? "").trim();
            if (!niche || !city || !country) continue;
            const limit = Math.min(Math.max(Number(raw.limit ?? 12), 1), 40);
            const useLocalAi = raw.useLocalAi !== false;
            const aiModel = typeof raw.aiModel === "string" && raw.aiModel.trim() ? raw.aiModel.trim() : undefined;
            const coords = resolveCoordsForCity(city, country);
            const intel = getCityIntel(city, niche);
            const alreadyQueued = campaignQueue.some(
              (q) =>
                (q.status === "queued" || q.status === "running" || q.status === "cooldown") &&
                q.city.toLowerCase() === city.toLowerCase() &&
                q.niche.toLowerCase() === niche.toLowerCase()
            );
            if (alreadyQueued) continue;

            const item: QueueItem = {
              id: queueState.nextId++,
              niche,
              city,
              country,
              lat: Number.isFinite(Number(raw.lat)) ? Number(raw.lat) : coords?.lat,
              lon: Number.isFinite(Number(raw.lon)) ? Number(raw.lon) : coords?.lon,
              limit,
              useLocalAi,
              aiModel,
              status: !force && !raw.force && intel.scannedRecently ? "skipped" : "queued",
              reason: !force && !raw.force && intel.scannedRecently ? "Already scanned within last 14 days" : undefined,
            };
            campaignQueue.push(item);
            added.push(item);
          }

          if (added.some((x) => x.status === "queued") && !queueState.paused) {
            void processCampaignQueue();
          }
          pushServerLog("info", "prospect", `Enqueued ${added.length} city target(s)`);
          sendJson(res, 200, { ok: true, added, campaignQueue });
          return;
        }

        if (method === "POST" && pathname === "/api/queue/control") {
          const body = await readJsonBody(req);
          const action = String(body.action ?? "").trim();
          if (action === "pause") {
            queueState.paused = true;
            pushServerLog("info", "prospect", "Campaign queue paused");
          } else if (action === "resume") {
            queueState.paused = false;
            void processCampaignQueue();
            pushServerLog("info", "prospect", "Campaign queue resumed");
          } else if (action === "cancel") {
            queueState.cancelRequested = true;
            queueState.paused = false;
          } else if (action === "clear") {
            for (let i = campaignQueue.length - 1; i >= 0; i--) {
              if (!["running", "cooldown"].includes(campaignQueue[i]!.status)) {
                campaignQueue.splice(i, 1);
              }
            }
          }
          sendJson(res, 200, { ok: true, campaignQueue, queuePaused: queueState.paused });
          return;
        }

        if (method === "POST" && pathname === "/api/runs/start") {
          if (activeRun.running) {
            sendJson(res, 409, { error: "A prospecting run is already in progress." });
            return;
          }
          const body = await readJsonBody(req);
          const niche = String(body.niche ?? "").trim();
          const city = String(body.city ?? "").trim();
          const country = String(body.country ?? "").trim();
          const limit = Math.min(Math.max(Number(body.limit ?? 12), 1), 40);
          const useLocalAi = body.useLocalAi !== false;
          const aiModel = typeof body.aiModel === "string" && body.aiModel.trim() ? body.aiModel.trim() : undefined;

          if (!niche || !city || !country) {
            sendJson(res, 400, { error: "niche, city, and country are required." });
            return;
          }

          void runSingleProspectJob({ niche, city, country, limit, useLocalAi, aiModel }).catch(() => {});

          sendJson(res, 202, { ok: true, label: `${niche} in ${city}, ${country}` });
          return;
        }

        if (pathname.startsWith("/api/")) {
          const db = openDatabase();
          const repo = new OutreachRepository(db);
          try {
            if (method === "GET" && pathname === "/api/overview") {
              const leads = repo.listLeads().map((l) => {
                const audit = l.audit_json ? JSON.parse(l.audit_json) : null;
                const score = l.opportunity_score && l.opportunity_score !== 50
                  ? l.opportunity_score
                  : computeOpportunityScore(l, audit);
                return {
                  ...l,
                  opportunity_score: score,
                  local_proof_url: l.proof_local_dir
                    ? "/" + path.relative(DIST_SITES_DIR, l.proof_local_dir).replace(/\\/g, "/") + "/"
                    : "",
                };
              });
              leads.sort((a, b) => (b.opportunity_score ?? 0) - (a.opportunity_score ?? 0));

              const dnc = repo.listDnc();
              const due = repo.listDueFollowUps();
              const drafts = listOutboxDrafts();
              const profile = loadProfile();
              const ai = await checkOllamaHealth();
              const framerTemplates = readFramerTemplates();
              const connections = await getConnectionsStatus();

              // Build conversion funnel analytics grouped by niche
              const nicheMap = new Map<string, { niche: string; total: number; drafted: number; sent: number; replied: number; booked: number; won: number; phoneOnly: number }>();
              for (const l of leads) {
                const key = l.niche.toLowerCase();
                const row = nicheMap.get(key) ?? { niche: l.niche, total: 0, drafted: 0, sent: 0, replied: 0, booked: 0, won: 0, phoneOnly: 0 };
                row.total++;
                if (l.status === "drafted") row.drafted++;
                if (l.status === "phone_only") row.phoneOnly++;
                if (["sent", "opened_replied", "call_booked", "won", "lost"].includes(l.status)) row.sent++;
                if (["opened_replied", "call_booked", "won"].includes(l.status)) row.replied++;
                if (["call_booked", "won"].includes(l.status)) row.booked++;
                if (l.status === "won") row.won++;
                nicheMap.set(key, row);
              }

              // Build market coordinates + group breakdown per scanned city for the 3D WebGL Earth pillars
              const marketMap = new Map<string, { city: string; country: string; lat: number; lon: number; total: number; no_site: number; weak_site: number; decent_site: number; drafted: number; niches: string[] }>();
              for (const l of leads) {
                const cityName = (l.city || "").trim();
                if (!cityName) continue;
                const key = cityName.toLowerCase();
                let entry = marketMap.get(key);
                if (!entry) {
                  const coords = resolveCoordsForCity(cityName, l.country || "");
                  if (!coords) continue;
                  entry = {
                    city: cityName,
                    country: l.country || "",
                    lat: coords.lat,
                    lon: coords.lon,
                    total: 0,
                    no_site: 0,
                    weak_site: 0,
                    decent_site: 0,
                    drafted: 0,
                    niches: [],
                  };
                  marketMap.set(key, entry);
                }
                entry.total++;
                if (l.group_type === "no_site") entry.no_site++;
                else if (l.group_type === "weak_site") entry.weak_site++;
                else entry.decent_site++;
                if (l.status === "drafted") entry.drafted++;
                if (l.niche && !entry.niches.includes(l.niche)) entry.niches.push(l.niche);
              }

              sendJson(res, 200, {
                profile,
                ai,
                framerTemplates,
                connections,
                analytics: Array.from(nicheMap.values()),
                marketStats: Array.from(marketMap.values()),
                campaignQueue,
                activeRun,
                stats: {
                  total: leads.length,
                  no_site: leads.filter((l) => l.group_type === "no_site").length,
                  weak_site: leads.filter((l) => l.group_type === "weak_site").length,
                  decent_site: leads.filter((l) => l.group_type === "decent_site").length,
                  drafted: leads.filter((l) => l.status === "drafted").length,
                  sent: leads.filter((l) => l.status === "sent").length,
                  phone_only: leads.filter((l) => l.status === "phone_only").length,
                  due_followups: due.length,
                  dnc_count: dnc.length,
                },
                leads,
                drafts,
                dnc,
                dueFollowUps: due,
              });
              return;
            }

            if (method === "GET" && pathname === "/api/export/csv") {
              const onlyPhone = parsedUrl.searchParams.get("phone_only") === "1";
              const leads = repo.listLeads().filter((l) => (!onlyPhone ? true : l.status === "phone_only" || Boolean(l.phone)));
              const headers = [
                "Score",
                "Business",
                "Niche",
                "City",
                "Country",
                "Group",
                "Status",
                "Email",
                "Phone",
                "Website",
                "Rating",
                "Reviews",
                "Proof Link",
                "Visible Problem",
                "Call Notes",
              ];
              const rows = leads.map((l) =>
                [
                  l.opportunity_score ?? 50,
                  l.business_name,
                  l.niche,
                  l.city,
                  l.country,
                  l.group_type,
                  l.status,
                  l.email,
                  l.phone,
                  l.website,
                  l.rating ?? "",
                  l.review_count ?? "",
                  l.proof_link,
                  l.visible_problem,
                  l.call_notes,
                ]
                  .map(csvCell)
                  .join(",")
              );
              const csv = [headers.join(","), ...rows].join("\r\n");
              res.writeHead(200, {
                "Content-Type": "text/csv; charset=utf-8",
                "Content-Disposition": `attachment; filename="cold-outreach-${onlyPhone ? "call-list" : "leads"}-${todayIso()}.csv"`,
              });
              res.end(csv);
              return;
            }

            const proofUrlMatch = pathname.match(/^\/api\/leads\/(\d+)\/proof-url$/);
            if (method === "POST" && proofUrlMatch) {
              const id = Number(proofUrlMatch[1]);
              const body = await readJsonBody(req);
              const url = String(body.url ?? "").trim();
              if (!url || !/^https?:\/\//i.test(url)) {
                sendJson(res, 400, { error: "Valid http(s) proof URL is required." });
                return;
              }
              const lead = repo.getLeadById(id);
              if (!lead) {
                sendJson(res, 404, { error: "Lead not found" });
                return;
              }
              const updated = repo.updateLead(id, { proof_link: url });
              const profile = loadProfile();
              if (updated.email) {
                const email = generateEmailForLead(updated, profile, "initial");
                await saveDraft(updated, email, profile, `framer-${todayIso()}`);
              }
              sendJson(res, 200, { ok: true, lead: updated });
              return;
            }

            const aiRewriteMatch = pathname.match(/^\/api\/leads\/(\d+)\/ai-rewrite$/);
            if (method === "POST" && aiRewriteMatch) {
              const id = Number(aiRewriteMatch[1]);
              const body = await readJsonBody(req);
              const model = typeof body.model === "string" ? body.model : undefined;
              const lead = repo.getLeadById(id);
              if (!lead) {
                sendJson(res, 404, { error: "Lead not found" });
                return;
              }
              const profile = loadProfile();
              const callPrep = await generateCallPrepScript(lead, model);
              repo.updateLead(id, { call_prep: callPrep });

              let usedAi = false;
              if (lead.email) {
                const resAi = await generateAiPersonalizedEmail(lead, profile, "initial", model);
                usedAi = resAi.usedAi;
                await saveDraft(lead, resAi.email, profile, `ai-${todayIso()}`);
              }
              sendJson(res, 200, { ok: true, usedAi, callPrep });
              return;
            }

            const leadPatchMatch = pathname.match(/^\/api\/leads\/(\d+)$/);
            if (method === "PATCH" && leadPatchMatch) {
              const id = Number(leadPatchMatch[1]);
              const body = await readJsonBody(req);
              const patch: Record<string, unknown> = {};
              if (typeof body.status === "string") patch.status = body.status as LeadStatus;
              if (typeof body.call_notes === "string") patch.call_notes = body.call_notes;
              if (typeof body.next_action_date === "string") patch.next_action_date = body.next_action_date;
              const updated = repo.updateLead(id, patch);
              sendJson(res, 200, { ok: true, lead: updated });
              return;
            }

            const markSentMatch = pathname.match(/^\/api\/leads\/(\d+)\/mark-sent$/);
            if (method === "POST" && markSentMatch) {
              const id = Number(markSentMatch[1]);
              const profile = loadProfile();
              const updated = repo.updateLead(id, {
                status: "sent",
                next_action_date: addDaysIso(profile.followUpDays[0] ?? 3),
              });
              sendJson(res, 200, { ok: true, lead: updated });
              return;
            }

            const optOutMatch = pathname.match(/^\/api\/leads\/(\d+)\/opt-out$/);
            if (method === "POST" && optOutMatch) {
              const id = Number(optOutMatch[1]);
              const updated = repo.markOptedOut(id, "opted_out_via_dashboard");
              sendJson(res, 200, { ok: true, lead: updated });
              return;
            }

            if (method === "POST" && pathname === "/api/dnc") {
              const body = await readJsonBody(req);
              repo.addDnc({
                email: String(body.email ?? ""),
                phone: String(body.phone ?? ""),
                domain: String(body.domain ?? ""),
                reason: String(body.reason ?? "manual_dashboard"),
              });
              sendJson(res, 200, { ok: true, dnc: repo.listDnc() });
              return;
            }

            if (method === "POST" && pathname === "/api/followups/run") {
              const profile = loadProfile();
              const today = todayIso();
              const due = repo.listDueFollowUps(today);
              let created = 0;
              for (const lead of due) {
                const dnc = repo.isOnDnc({ email: lead.email, phone: lead.phone, website: lead.website });
                if (dnc.blocked) {
                  repo.updateLead(lead.id, { status: "opted_out", next_action_date: "" });
                  continue;
                }
                const step = lead.follow_up_count === 0 ? "followup_1" : "followup_2";
                const email = generateEmailForLead(lead, profile, step);
                await saveDraft(lead, email, profile, `followups-${today}`);
                const nextCount = lead.follow_up_count + 1;
                const nextDate =
                  nextCount === 1
                    ? addDaysIso((profile.followUpDays[1] ?? 7) - (profile.followUpDays[0] ?? 3), today)
                    : "";
                repo.updateLead(lead.id, { follow_up_count: nextCount, next_action_date: nextDate });
                created++;
              }
              sendJson(res, 200, { ok: true, dueCount: due.length, draftsCreated: created });
              return;
            }

            if (method === "POST" && pathname === "/api/sync-notion") {
              const result = await syncLeadsToNotion(repo);
              sendJson(res, 200, result);
              return;
            }

            if (method === "POST" && pathname === "/api/deploy") {
              const result = await deployToNetlify(true);
              sendJson(res, result.ok ? 200 : 400, result);
              return;
            }

            if (method === "POST" && pathname === "/api/proofs/rebuild-previews") {
              const profile = loadProfile();
              const noSiteLeads = repo.listLeads({ group: "no_site" });
              for (const lead of noSiteLeads) {
                const built = await buildProofForLead(lead, profile);
                repo.updateLead(lead.id, { proof_link: built.publicUrl, proof_local_dir: built.localDir });
              }
              writeSitesIndex();
              sendJson(res, 200, { ok: true, rebuilt: noSiteLeads.length });
              return;
            }

            if (method === "POST" && pathname === "/api/gmail/check-replies") {
              const result = await checkGmailRepliesAndOptOuts(repo);
              sendJson(res, 200, result);
              return;
            }

            if (method === "POST" && pathname === "/api/gmail/push-drafts") {
              const result = await pushDraftsToGmail(repo);
              sendJson(res, 200, result);
              return;
            }

            if (method === "POST" && pathname === "/api/ops/ai-polish-all") {
              const body = await readJsonBody(req);
              const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined;
              const profile = loadProfile();
              const targets = repo.listLeads({ status: "drafted" });
              let polished = 0;
              for (const lead of targets) {
                const prep = await generateCallPrepScript(lead, model);
                repo.updateLead(lead.id, { call_prep: prep });
                if (lead.email) {
                  const aiRes = await generateAiPersonalizedEmail(lead, profile, "initial", model);
                  await saveDraft(lead, aiRes.email, profile, `ai-${todayIso()}`);
                }
                polished++;
              }
              sendJson(res, 200, { ok: true, polished });
              return;
            }

            sendJson(res, 404, { error: "API route not found" });
            return;
          } finally {
            db.close();
          }
        }

        let filePath = path.join(DIST_SITES_DIR, pathname);
        if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
          filePath = path.join(filePath, "index.html");
        }
        if (filePath.startsWith(DIST_SITES_DIR) && fs.existsSync(filePath)) {
          const ext = path.extname(filePath).toLowerCase();
          res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
          fs.createReadStream(filePath).pipe(res);
          return;
        }

        res.writeHead(404);
        res.end("Not found");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        pushServerLog("error", "server", `Unhandled route error: ${message}`, { path: reqUrl });
        sendJson(res, 500, { error: message });
      }
    });

    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      pushServerLog("info", "server", `Meridian dashboard listening on http://127.0.0.1:${port}`);
      setImmediate(() => {
        try {
          getGlobalCities();
          getWorldVectors();
        } catch {}
      });
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => server.close(),
      });
    });
  });
}
