import fs from "node:fs";
import path from "node:path";
import Handlebars from "handlebars";
import { ROOT_DIR, normalizePhone } from "../config.js";
import type { LeadRecord, ProfileConfig } from "../types.js";
import type { TemplateMetadata } from "./template-selector.js";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function copyTemplateAssets(srcDir: string, outDir: string, context?: Record<string, unknown>): void {
  fs.mkdirSync(outDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(outDir, entry.name);
    if (entry.isDirectory()) {
      copyTemplateAssets(srcPath, destPath, context);
    } else if (entry.name.endsWith(".svg") && context) {
      const rawSvg = fs.readFileSync(srcPath, "utf-8");
      if (/\{\{[^{}]+\}\}/.test(rawSvg)) {
        fs.writeFileSync(destPath, Handlebars.compile(rawSvg)(context), "utf-8");
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    } else if (!entry.name.endsWith(".html")) {
      // Non-HTML assets (CSS, JS, images, fonts, LICENSE.txt) copied directly
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function buildConceptBannerHtml(lead: LeadRecord, profile: ProfileConfig): string {
  const biz = escapeHtml(lead.business_name);
  const sender = escapeHtml(profile.senderName);
  const studio = escapeHtml(profile.businessName);
  const booking = escapeHtml(profile.bookingUrl || "#");
  return `
<style>header.fixed.top-0, .site-header.fixed { top: 40px !important; }</style>
<div id="meridian-concept-banner" style="background:#0f172a;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;line-height:1.4;padding:10px 18px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:12px;border-bottom:1px solid rgba(255,255,255,0.12);position:relative;z-index:9999;">
  <span style="background:#2563eb;color:#fff;font-weight:700;font-size:11px;padding:3px 9px;border-radius:999px;letter-spacing:0.04em;text-transform:uppercase;">Concept Preview</span>
  <span>Concept preview made for <strong style="color:#fff;">${biz}</strong> — prepared by ${sender} (${studio})</span>
  <a href="${booking}" style="color:#93c5fd;font-weight:600;text-decoration:underline;">Book a 10-minute walkthrough →</a>
</div>`;
}

function buildRealBusinessSectionHtml(lead: LeadRecord): string {
  const services: string[] = (() => {
    try {
      return JSON.parse(lead.services_json || "[]");
    } catch {
      return [];
    }
  })();
  const quotes: string[] = (() => {
    try {
      return JSON.parse(lead.review_quotes_json || "[]");
    } catch {
      return [];
    }
  })();

  const hasRating = lead.rating !== null && lead.rating !== undefined;
  const biz = escapeHtml(lead.business_name);
  const city = escapeHtml(lead.city);
  const address = escapeHtml(lead.address || `${lead.city}, ${lead.country}`);
  const phone = escapeHtml(lead.phone || "");
  const phoneHref = escapeHtml(normalizePhone(lead.phone) || lead.phone || "");
  const hours = escapeHtml(lead.hours || "");

  const serviceListHtml =
    services.length > 0
      ? `<div style="margin-top:20px;">
          <h3 style="font-size:14px;text-transform:uppercase;letter-spacing:0.06em;color:#475569;margin:0 0 10px;">Listed Services</h3>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${services
              .slice(0, 8)
              .map(
                (s) =>
                  `<span style="background:#f1f5f9;color:#0f172a;padding:6px 12px;border-radius:999px;font-size:13px;font-weight:600;border:1px solid #cbd5e1;">${escapeHtml(s)}</span>`
              )
              .join("")}
          </div>
        </div>`
      : "";

  const reviewsHtml =
    quotes.length > 0
      ? `<div style="margin-top:20px;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;">
          ${quotes
            .slice(0, 3)
            .map(
              (q) =>
                `<blockquote style="margin:0;padding:16px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;color:#1e293b;font-size:14px;line-height:1.5;">
                  <div style="color:#f59e0b;font-weight:700;margin-bottom:6px;">★★★★★</div>
                  <p style="margin:0;font-style:italic;">"${escapeHtml(q)}"</p>
                  <footer style="margin-top:8px;font-size:12px;color:#64748b;font-weight:600;">Verified Google Review · ${city}</footer>
                </blockquote>`
            )
            .join("")}
        </div>`
      : hasRating
      ? `<p style="margin:14px 0 0;font-size:14px;color:#334155;">Google Business Profile: <strong>★ ${lead.rating!.toFixed(1)}</strong>${lead.review_count ? ` across <strong>${lead.review_count} local reviews</strong>` : ""} in ${city}.</p>`
      : "";

  return `
<section id="meridian-verified-profile" style="background:#f8fafc;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;padding:40px 20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:1040px;margin:0 auto;">
    <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;margin-bottom:14px;">
      <div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#2563eb;">Verified Local Business Details</div>
        <h2 style="font-size:24px;font-weight:800;margin:4px 0 0;color:#0f172a;">${biz} — ${city}</h2>
      </div>
      ${phone ? `<a href="tel:${phoneHref}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 18px;border-radius:10px;">Call ${phone}</a>` : ""}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:18px;font-size:14px;color:#475569;">
      <span><strong>Address:</strong> ${address}</span>
      ${hours ? `<span><strong>Hours:</strong> ${hours}</span>` : ""}
    </div>
    ${serviceListHtml}
    ${reviewsHtml}
  </div>
</section>`;
}

export interface RenderBundleResult {
  templateId: string;
  templateName: string;
  outDir: string;
  pagesRendered: string[];
  leftoverWarnings: string[];
}

export function renderTemplateBundle(
  template: TemplateMetadata,
  lead: LeadRecord,
  profile: ProfileConfig,
  outDir: string
): RenderBundleResult {
  const srcDir = path.resolve(ROOT_DIR, template.path);
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Template folder not found: ${srcDir}`);
  }

  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }

  const shortPhone = normalizePhone(lead.phone) || lead.phone || "";
  const context = {
    businessName: lead.business_name,
    shortName: lead.business_name.split(/\s+/).slice(0, 2).join(" "),
    niche: lead.niche,
    city: lead.city,
    country: lead.country,
    address: lead.address || `${lead.city}, ${lead.country}`,
    phoneDisplay: lead.phone || "Contact Local Office",
    phoneHref: shortPhone,
    contactEmail: lead.email || profile.senderEmail || "contact@example.com",
    hours: lead.hours || "Mon–Fri · Call for availability",
    rating: lead.rating !== null && lead.rating !== undefined ? lead.rating.toFixed(1) : "",
    reviewCount: lead.review_count ?? "",
    senderName: profile.senderName,
    senderBusiness: profile.businessName,
    bookingUrl: profile.bookingUrl || "#",
    conceptBanner: buildConceptBannerHtml(lead, profile),
    realBusinessSection: buildRealBusinessSectionHtml(lead),
  };

  copyTemplateAssets(srcDir, outDir, context);

  const htmlFiles = fs
    .readdirSync(srcDir)
    .filter((f) => f.endsWith(".html") && f !== "START-HERE.html");

  const pagesRendered: string[] = [];
  const leftoverWarnings: string[] = [];

  for (const file of htmlFiles) {
    const raw = fs.readFileSync(path.join(srcDir, file), "utf-8");
    const compiled = Handlebars.compile(raw, { noEscape: false });
    const rendered = compiled(context);

    // Ensure phoneHref / contactEmail never produce broken mailto: or tel: when blank
    const sanitized = rendered.replace(/href="tel:"/gi, 'href="#contact"');
    fs.writeFileSync(path.join(outDir, file), sanitized, "utf-8");
    pagesRendered.push(file);

    if (file === "index.html") {
      // Check for unreplaced Handlebars tags
      if (/\{\{[^{}]+\}\}/.test(sanitized)) {
        leftoverWarnings.push("Unreplaced Handlebars expression found in index.html");
      }
      // Check for leftover fictional demo tokens
      const tokens = template.demoTokens;
      if (tokens) {
        for (const p of tokens.phones) {
          if (p && sanitized.includes(p)) leftoverWarnings.push(`Leftover demo phone: ${p}`);
        }
        for (const e of tokens.emails) {
          if (e && sanitized.includes(e)) leftoverWarnings.push(`Leftover demo email: ${e}`);
        }
      }
    }
  }

  return {
    templateId: template.id,
    templateName: template.name,
    outDir,
    pagesRendered,
    leftoverWarnings,
  };
}
