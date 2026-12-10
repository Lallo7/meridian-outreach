import * as cheerio from "cheerio";
import { extractDomain } from "../config.js";
import { isSocialOrDirectoryDomain } from "../db/repository.js";

const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}\b/g;

const IGNORED_EMAIL_DOMAINS = new Set([
  "example.com",
  "sentry.io",
  "wixpress.com",
  "wix.com",
  "squarespace.com",
  "wordpress.com",
  "wordpress.org",
  "cloudflare.com",
  "googleapis.com",
  "googleusercontent.com",
  "w3.org",
  "schema.org",
  "gravatar.com",
]);

const IGNORED_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".css", ".js"];

function isValidBusinessEmail(email: string): boolean {
  const lower = email.toLowerCase().trim();
  if (lower.length < 6 || lower.length > 100) return false;
  if (IGNORED_EXTENSIONS.some((ext) => lower.endsWith(ext))) return false;
  const domain = lower.split("@")[1];
  if (!domain || IGNORED_EMAIL_DOMAINS.has(domain)) return false;
  if (lower.startsWith("noreply@") || lower.startsWith("no-reply@") || lower.startsWith("donotreply@")) {
    return false;
  }
  return true;
}

function extractEmailsFromHtml(html: string): string[] {
  const $ = cheerio.load(html);
  const found = new Set<string>();

  // 1. Check mailto: links first (highest confidence)
  $('a[href^="mailto:"]').each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const cleaned = href.replace(/^mailto:/i, "").split("?")[0]?.trim().toLowerCase();
    if (cleaned && isValidBusinessEmail(cleaned)) {
      found.add(cleaned);
    }
  });

  // 2. Check visible text (strip scripts/styles to avoid JS bundle noise)
  $("script, style, noscript").remove();
  const text = $.text();
  const matches = text.match(EMAIL_REGEX) ?? [];
  for (const m of matches) {
    const cleaned = m.toLowerCase().trim();
    if (isValidBusinessEmail(cleaned)) {
      found.add(cleaned);
    }
  }

  return Array.from(found);
}

function scoreEmail(email: string, siteDomain: string): number {
  let score = 0;
  const [local, domain] = email.split("@");
  if (siteDomain && domain === siteDomain) score += 10;
  if (["info", "hello", "contact", "enquiries", "bookings", "office", "admin", "sales"].includes(local ?? "")) {
    score += 3;
  }
  return score;
}

async function fetchHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("text/html")) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/**
 * Politely checks ONLY the business's own homepage + up to 2 contact/about pages
 * for a published email address. Never guesses or fabricates emails.
 */
export async function findPublishedEmail(websiteUrl: string): Promise<{ email: string; source: string } | null> {
  if (!websiteUrl) return null;
  const domain = extractDomain(websiteUrl);
  if (!domain || isSocialOrDirectoryDomain(domain)) return null;

  const baseUrl = websiteUrl.startsWith("http") ? websiteUrl : `https://${websiteUrl}`;
  const candidates: Array<{ email: string; source: string }> = [];

  const homeHtml = await fetchHtml(baseUrl);
  if (!homeHtml) return null;

  for (const email of extractEmailsFromHtml(homeHtml)) {
    candidates.push({ email, source: baseUrl });
  }

  // If not found on homepage, check up to 2 internal contact/about links
  if (candidates.length === 0) {
    const $ = cheerio.load(homeHtml);
    const contactUrls = new Set<string>();
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href") ?? "";
      const label = $(el).text().toLowerCase();
      if (/(contact|about|enquir|get-in-touch|book)/i.test(href) || /(contact|about|enquir)/i.test(label)) {
        try {
          const resolved = new URL(href, baseUrl).toString();
          if (extractDomain(resolved) === domain) {
            contactUrls.add(resolved);
          }
        } catch {
          // ignore malformed href
        }
      }
    });

    const pagesToCheck = Array.from(contactUrls).slice(0, 2);
    for (const pageUrl of pagesToCheck) {
      const html = await fetchHtml(pageUrl);
      if (!html) continue;
      for (const email of extractEmailsFromHtml(html)) {
        candidates.push({ email, source: pageUrl });
      }
      if (candidates.length > 0) break;
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => scoreEmail(b.email, domain) - scoreEmail(a.email, domain));
  return candidates[0] ?? null;
}
