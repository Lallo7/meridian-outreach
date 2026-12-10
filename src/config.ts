import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import type { ProfileConfig } from "./types.js";

dotenv.config();

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.join(ROOT_DIR, "data");
export const DB_PATH = path.join(DATA_DIR, "outreach.db");
export const DIST_SITES_DIR = path.join(ROOT_DIR, "dist", "sites");
export const OUTBOX_DIR = path.join(ROOT_DIR, "outbox");
export const RUNS_DIR = path.join(ROOT_DIR, "runs");
export const TEMPLATES_DIR = path.join(ROOT_DIR, "templates");

export function loadProfile(): ProfileConfig {
  const profilePath = path.join(ROOT_DIR, "config", "profile.json");
  if (!fs.existsSync(profilePath)) {
    return {
      senderName: "Lallo",
      businessName: "Lallo Web Studio",
      senderEmail: "hello@lalloweb.example",
      bookingUrl: "https://cal.com/lallo/10min",
      proofBaseUrl: "https://lallo-proofs.netlify.app",
      ttsVoice: "en-US-AndrewNeural",
      mentionPrice: false,
      optOutLine: "Not interested? Reply 'no' and I won't contact you again.",
      followUpDays: [3, 7],
    };
  }
  return JSON.parse(fs.readFileSync(profilePath, "utf-8")) as ProfileConfig;
}

export function loadChainsBlocklist(): string[] {
  const blocklistPath = path.join(ROOT_DIR, "config", "chains-blocklist.json");
  if (!fs.existsSync(blocklistPath)) return [];
  const parsed = JSON.parse(fs.readFileSync(blocklistPath, "utf-8")) as { chains?: string[] };
  return (parsed.chains ?? []).map((c) => c.toLowerCase());
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function makeLeadSlug(businessName: string, city: string): string {
  const biz = slugify(businessName);
  const c = slugify(city);
  if (!c || biz === c || biz.endsWith(`-${c}`) || biz.includes(`-${c}-`)) {
    return biz.slice(0, 60);
  }
  return `${biz}-${c}`.slice(0, 60);
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D+/g, "");
}

export function extractDomain(urlOrEmail: string): string {
  const raw = urlOrEmail.trim().toLowerCase();
  if (!raw) return "";
  if (raw.includes("@") && !raw.includes("://")) {
    return raw.split("@")[1]?.replace(/^www\./, "") ?? "";
  }
  try {
    const withProto = raw.startsWith("http") ? raw : `https://${raw}`;
    return new URL(withProto).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(days: number, fromIso = todayIso()): string {
  const d = new Date(`${fromIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
