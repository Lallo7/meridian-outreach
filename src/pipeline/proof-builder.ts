import fs from "node:fs";
import path from "node:path";
import { DIST_SITES_DIR, TEMPLATES_DIR } from "../config.js";
import type { AuditCheckResult, LeadRecord, ProfileConfig } from "../types.js";
import { generateVoiceoverAudio } from "./voiceover.js";
import { selectTemplateForLead } from "./template-selector.js";
import { renderTemplateBundle } from "./template-renderer.js";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderTemplate(templatePath: string, vars: Record<string, string>): string {
  let html = fs.readFileSync(templatePath, "utf-8");
  for (const [key, value] of Object.entries(vars)) {
    html = html.replaceAll(`{{${key}}}`, value);
  }
  return html;
}

function titleCase(str: string): string {
  return str.replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface BuiltProof {
  localDir: string;
  relativePath: string;
  publicUrl: string;
  templateId?: string;
  templateName?: string;
  leftoverWarnings?: string[];
  voiceoverProvider?: "elevenlabs" | "kokoro-neural" | "windows-tts" | "none";
}

export async function buildProofForLead(
  lead: LeadRecord,
  profile: ProfileConfig,
  competitor?: { lead: LeadRecord; audit: AuditCheckResult } | null,
  preferredTemplateId?: string
): Promise<BuiltProof> {
  const baseUrl = profile.proofBaseUrl.replace(/\/+$/, "");

  if (lead.group_type === "no_site") {
    const rel = `preview/${lead.slug}`;
    const outDir = path.join(DIST_SITES_DIR, rel);
    const selected = selectTemplateForLead(lead, preferredTemplateId);
    const rendered = renderTemplateBundle(selected.template, lead, profile, outDir);

    return {
      localDir: outDir,
      relativePath: rel,
      publicUrl: `${baseUrl}/${rel}/`,
      templateId: rendered.templateId,
      templateName: rendered.templateName,
      leftoverWarnings: rendered.leftoverWarnings,
    };
  }

  const audit: AuditCheckResult = JSON.parse(lead.audit_json || "{}");

  if (lead.group_type === "weak_site") {
    const rel = `audit/${lead.slug}`;
    const outDir = path.join(DIST_SITES_DIR, rel);
    fs.mkdirSync(outDir, { recursive: true });

    // Copy screenshots into the static bundle so links never expire
    const shotsHtmlParts: string[] = [];
    if (audit.desktopScreenshotPath && fs.existsSync(audit.desktopScreenshotPath)) {
      fs.copyFileSync(audit.desktopScreenshotPath, path.join(outDir, "desktop.png"));
      shotsHtmlParts.push(
        `<div class="shot-frame"><img src="./desktop.png" alt="Desktop view of ${escapeHtml(lead.business_name)}" /><div class="shot-caption">Desktop view (1440×900)</div></div>`
      );
    }
    if (audit.mobileScreenshotPath && fs.existsSync(audit.mobileScreenshotPath)) {
      fs.copyFileSync(audit.mobileScreenshotPath, path.join(outDir, "mobile.png"));
      shotsHtmlParts.push(
        `<div class="shot-frame"><img src="./mobile.png" alt="Mobile view of ${escapeHtml(lead.business_name)}" /><div class="shot-caption">Mobile view (390×844)</div></div>`
      );
    }
    if (shotsHtmlParts.length === 0) {
      shotsHtmlParts.push(
        `<div class="shot-frame"><div class="shot-caption">The website could not be rendered cleanly during automated testing (${escapeHtml(audit.url || lead.website)}).</div></div>`
      );
    }

    // Generate 45-60s voiceover audio bundled directly into the static folder
    const voice = await generateVoiceoverAudio(lead, audit, profile, outDir);
    fs.writeFileSync(path.join(outDir, "voice-script.txt"), voice.script, "utf-8");

    const audioSection =
      voice.generated && voice.fileName
        ? `<div class="audio-box"><h2>Listen to the 60-Second Walkthrough</h2><p>Press play for a quick plain-English summary of what we found on ${escapeHtml(lead.business_name)}'s site.</p><audio controls preload="metadata" src="./${voice.fileName}"></audio></div>`
        : "";

    const problems = (audit.topProblems ?? []).slice(0, 3);
    const problemsHtml =
      problems.length > 0
        ? problems
            .map(
              (p) =>
                `<div class="issue"><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.plainExplanation)}</p><p class="cost">Impact: ${escapeHtml(p.businessCost)}</p></div>`
            )
            .join("\n")
        : `<div class="issue"><h3>Mobile & Conversion Gaps</h3><p>Key mobile usability and tap-to-call elements are missing.</p><p class="cost">Impact: Local callers on phones drop off before contacting you.</p></div>`;

    const speedVal = audit.mobilePageSpeed !== null ? `${audit.mobilePageSpeed}/100` : audit.loadTimeMs ? `${(audit.loadTimeMs / 1000).toFixed(1)}s` : "N/A";
    const speedClass = audit.mobilePageSpeed !== null ? (audit.mobilePageSpeed < 50 ? "bad" : audit.mobilePageSpeed < 80 ? "warn" : "good") : "warn";

    const html = renderTemplate(path.join(TEMPLATES_DIR, "audit", "audit.html"), {
      BUSINESS_NAME: escapeHtml(lead.business_name),
      WEBSITE_URL: escapeHtml(audit.url || lead.website),
      NICHE: escapeHtml(lead.niche),
      CITY: escapeHtml(lead.city),
      COUNTRY: escapeHtml(lead.country),
      DATE_CHECKED: escapeHtml(lead.date_checked),
      AUDIO_SECTION: audioSection,
      PAGESPEED_DISPLAY: escapeHtml(speedVal),
      SPEED_CLASS: speedClass,
      HTTPS_DISPLAY: audit.hasHttps ? "Secure" : "Missing",
      HTTPS_CLASS: audit.hasHttps ? "good" : "bad",
      MOBILE_DISPLAY: audit.isMobileFriendly ? "OK" : "Issues",
      MOBILE_CLASS: audit.isMobileFriendly ? "good" : "bad",
      CTA_DISPLAY: audit.hasClickToCall || audit.hasBookingOrCta ? "Present" : "Missing",
      CTA_CLASS: audit.hasClickToCall || audit.hasBookingOrCta ? "good" : "bad",
      SCREENSHOTS_HTML: shotsHtmlParts.join("\n"),
      PROBLEMS_HTML: problemsHtml,
      SENDER_NAME: escapeHtml(profile.senderName),
      SENDER_BUSINESS: escapeHtml(profile.businessName),
      BOOKING_URL: escapeHtml(profile.bookingUrl),
    });

    fs.writeFileSync(path.join(outDir, "index.html"), html, "utf-8");
    return {
      localDir: outDir,
      relativePath: rel,
      publicUrl: `${baseUrl}/${rel}/`,
      voiceoverProvider: voice.provider,
    };
  }

  // Decent site -> Competitor Comparison Page
  const rel = `compare/${lead.slug}`;
  const outDir = path.join(DIST_SITES_DIR, rel);
  fs.mkdirSync(outDir, { recursive: true });

  const compName = competitor?.lead.business_name || lead.competitor_name || `Top Local ${titleCase(lead.niche)}`;
  const compAudit = competitor?.audit;

  const shotsParts: string[] = [];
  if (audit.desktopScreenshotPath && fs.existsSync(audit.desktopScreenshotPath)) {
    fs.copyFileSync(audit.desktopScreenshotPath, path.join(outDir, "lead-desktop.png"));
    shotsParts.push(
      `<div class="shot-frame"><img src="./lead-desktop.png" alt="${escapeHtml(lead.business_name)}" /><div class="shot-cap">${escapeHtml(lead.business_name)} (Your Site)</div></div>`
    );
  }
  if (compAudit?.desktopScreenshotPath && fs.existsSync(compAudit.desktopScreenshotPath)) {
    fs.copyFileSync(compAudit.desktopScreenshotPath, path.join(outDir, "comp-desktop.png"));
    shotsParts.push(
      `<div class="shot-frame"><img src="./comp-desktop.png" alt="${escapeHtml(compName)}" /><div class="shot-cap">${escapeHtml(compName)} (Local Competitor)</div></div>`
    );
  }

  const fmtSpeed = (a?: AuditCheckResult) =>
    a?.mobilePageSpeed !== null && a?.mobilePageSpeed !== undefined
      ? `${a.mobilePageSpeed}/100`
      : a?.loadTimeMs
      ? `${(a.loadTimeMs / 1000).toFixed(1)}s load`
      : "Checked";

  const fmtReviews = (l?: LeadRecord) =>
    l?.rating && l?.review_count ? `★ ${l.rating.toFixed(1)} (${l.review_count})` : l?.rating ? `★ ${l.rating.toFixed(1)}` : "Listed";

  const html = renderTemplate(path.join(TEMPLATES_DIR, "compare", "compare.html"), {
    BUSINESS_NAME: escapeHtml(lead.business_name),
    COMPETITOR_NAME: escapeHtml(compName),
    WEBSITE_URL: escapeHtml(audit.url || lead.website),
    NICHE: escapeHtml(lead.niche),
    CITY: escapeHtml(lead.city),
    COUNTRY: escapeHtml(lead.country),
    DATE_CHECKED: escapeHtml(lead.date_checked),
    LEAD_SPEED: escapeHtml(fmtSpeed(audit)),
    COMP_SPEED: escapeHtml(fmtSpeed(compAudit)),
    LEAD_MOBILE: audit.isMobileFriendly ? "Mobile-friendly" : "Needs tuning",
    COMP_MOBILE: compAudit ? (compAudit.isMobileFriendly ? "Mobile-friendly" : "Needs tuning") : "Mobile-friendly",
    LEAD_REVIEWS: escapeHtml(fmtReviews(lead)),
    COMP_REVIEWS: escapeHtml(fmtReviews(competitor?.lead)),
    LEAD_CTA: audit.hasClickToCall && audit.hasBookingOrCta ? "Call + Booking" : audit.hasClickToCall ? "Call only" : "Limited CTA",
    COMP_CTA: compAudit
      ? compAudit.hasClickToCall && compAudit.hasBookingOrCta
        ? "Call + Booking"
        : "Visible CTA"
      : "Prominent Call + Booking",
    LEAD_RANK: lead.maps_rank ? `#${lead.maps_rank} on Google Maps` : "Lower in local pack",
    COMP_RANK: competitor?.lead.maps_rank ? `#${competitor.lead.maps_rank} on Google Maps` : "Higher in local pack",
    SCREENSHOTS_HTML: shotsParts.join("\n") || `<p>Visual snapshots available on request.</p>`,
    SENDER_NAME: escapeHtml(profile.senderName),
    SENDER_BUSINESS: escapeHtml(profile.businessName),
    BOOKING_URL: escapeHtml(profile.bookingUrl),
  });

  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf-8");
  return { localDir: outDir, relativePath: rel, publicUrl: `${baseUrl}/${rel}/` };
}
