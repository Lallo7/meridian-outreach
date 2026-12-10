import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DATA_DIR, RUNS_DIR, loadProfile, slugify, todayIso } from "../config.js";
import { OutreachRepository } from "../db/repository.js";
import { openDatabase } from "../db/schema.js";
import type { AuditCheckResult, LeadRecord, RawLead } from "../types.js";
import { auditWebsite } from "./auditor.js";
import { writeSitesIndex } from "./deployer.js";
import { generateEmailForLead } from "./email-generator.js";
import { findPublishedEmail } from "./email-finder.js";
import { filterRawLeads } from "./filter.js";
import { saveDraft } from "./gmail-drafter.js";
import { generateAiPersonalizedEmail, generateCallPrepScript } from "./local-ai.js";
import { discoverLeadsFromMaps } from "./maps-scraper.js";
import { buildProofForLead } from "./proof-builder.js";
import { computeOpportunityScore, estimateLocalMobileScore } from "./scoring.js";

export interface PipelineRunOptions {
  rawLeads: RawLead[];
  batchName?: string;
  skipAudit?: boolean;
  skipProofs?: boolean;
  skipDrafts?: boolean;
  useLocalAi?: boolean;
  aiModel?: string;
  onProgress?: (msg: string) => void;
}

export interface PipelineRunSummary {
  totalFound: number;
  qualified: number;
  groups: { no_site: number; weak_site: number; decent_site: number };
  draftsReady: number;
  aiDraftsUsed: number;
  phoneOnly: number;
  outboxDir: string;
}

export async function runLeadPipeline(opts: PipelineRunOptions): Promise<PipelineRunSummary> {
  const log = opts.onProgress ?? (() => {});
  const batchName = opts.batchName || todayIso();
  const db = openDatabase();
  const repo = new OutreachRepository(db);

  try {
    const profile = loadProfile();
    const { accepted, rejected } = filterRawLeads(opts.rawLeads, repo);
    log(`Filtered ${opts.rawLeads.length} raw listings -> ${accepted.length} qualified, ${rejected.length} skipped.`);

    const inserted: LeadRecord[] = [];
    for (const item of accepted) {
      inserted.push(repo.insertLead(item, "no_site"));
    }

    const auditedMap = new Map<number, AuditCheckResult>();
    if (!opts.skipAudit && inserted.length > 0) {
      log(`Auditing ${inserted.length} businesses with local Playwright...`);
      const browser = await chromium.launch({ headless: true });
      try {
        for (let idx = 0; idx < inserted.length; idx++) {
          const lead = inserted[idx]!;
          log(`[Audit ${idx + 1}/${inserted.length}] ${lead.business_name}...`);
          const shotDir = path.join(DATA_DIR, "screenshots", lead.slug);
          const { group, audit } = await auditWebsite(lead.website, shotDir, browser);

          // Fill local estimated mobile performance score when public PageSpeed API is rate-limited
          if (group !== "no_site" && audit.reachable && audit.mobilePageSpeed === null) {
            audit.mobilePageSpeed = estimateLocalMobileScore(
              audit.loadTimeMs,
              audit.hasHttps,
              audit.isMobileFriendly,
              audit.hasBrokenAssets
            );
          }
          auditedMap.set(lead.id, audit);

          let email = lead.email;
          let emailSource = lead.email_source;
          if (!email && lead.website && group !== "no_site") {
            const found = await findPublishedEmail(lead.website);
            if (found) {
              email = found.email;
              emailSource = found.source;
              log(`  -> Found published email: ${email}`);
            }
          }

          if (email) {
            const dnc = repo.isOnDnc({ email, phone: lead.phone, website: lead.website });
            if (dnc.blocked) {
              repo.updateLead(lead.id, { status: "opted_out", visible_problem: dnc.reason ?? "DNC" });
              continue;
            }
          }

          const visibleProblem = audit.topProblems[0]?.plainExplanation ?? "";
          const oppScore = computeOpportunityScore(
            { ...lead, group_type: group, email },
            audit
          );

          repo.updateLead(lead.id, {
            group_type: group,
            email,
            email_source: emailSource,
            visible_problem: visibleProblem,
            status: email ? "discovered" : "phone_only",
            audit_json: JSON.stringify(audit),
            opportunity_score: oppScore,
            date_checked: todayIso(),
          });
        }
      } finally {
        await browser.close();
      }
    }

    const refreshed = inserted.map((l) => repo.getLeadById(l.id)!).filter((l) => l.status !== "opted_out");
    const sortedCompetitors = [...refreshed]
      .filter((l) => l.group_type === "decent_site" && l.website)
      .sort((a, b) => (a.maps_rank ?? 999) - (b.maps_rank ?? 999) || (b.review_count ?? 0) - (a.review_count ?? 0));

    let draftsReady = 0;
    let aiDraftsUsed = 0;
    let phoneOnly = 0;

    for (const lead of refreshed) {
      const bestComp = sortedCompetitors.find((c) => c.id !== lead.id) ?? null;
      if (lead.group_type === "decent_site" && bestComp) {
        repo.updateLead(lead.id, {
          competitor_name: bestComp.business_name,
          competitor_website: bestComp.website,
        });
      }

      const currentLead = repo.getLeadById(lead.id)!;

      if (!opts.skipProofs) {
        log(`Building ${currentLead.group_type} proof for ${currentLead.business_name}...`);
        const compAudit = bestComp ? auditedMap.get(bestComp.id) ?? JSON.parse(bestComp.audit_json || "{}") : null;
        const proof = await buildProofForLead(
          currentLead,
          profile,
          bestComp && compAudit ? { lead: bestComp, audit: compAudit } : null
        );
        repo.updateLead(currentLead.id, {
          proof_link: proof.publicUrl,
          proof_local_dir: proof.localDir,
        });
      }

      // Generate Call Prep sheet (local Ollama AI or fast deterministic fallback)
      const leadWithProof = repo.getLeadById(currentLead.id)!;
      const callPrep = opts.useLocalAi
        ? await generateCallPrepScript(leadWithProof, opts.aiModel)
        : [
            `• Opener: "Hi, I'm ${profile.senderName} — saw ${leadWithProof.business_name} in ${leadWithProof.city} and built a quick ${leadWithProof.group_type === "no_site" ? "concept preview" : "website audit"}."`,
            `• Hook: ${leadWithProof.visible_problem || "Quick mobile & tap-to-call upgrades help capture more local callers."}`,
            `• Close: "Worth a 10-minute look this week?"`,
          ].join("\n");

      const oppScore = computeOpportunityScore(
        leadWithProof,
        leadWithProof.audit_json ? JSON.parse(leadWithProof.audit_json) : null
      );
      repo.updateLead(leadWithProof.id, { call_prep: callPrep, opportunity_score: oppScore });

      const readyLead = repo.getLeadById(currentLead.id)!;
      if (!readyLead.email) {
        phoneOnly++;
        repo.updateLead(readyLead.id, { status: "phone_only" });
        continue;
      }

      if (!opts.skipDrafts) {
        const dnc = repo.isOnDnc({ email: readyLead.email, phone: readyLead.phone, website: readyLead.website });
        if (dnc.blocked) {
          repo.updateLead(readyLead.id, { status: "opted_out" });
          continue;
        }

        let email = generateEmailForLead(readyLead, profile, "initial");
        if (opts.useLocalAi) {
          log(`Writing local AI email for ${readyLead.business_name}...`);
          const aiRes = await generateAiPersonalizedEmail(readyLead, profile, "initial", opts.aiModel);
          email = aiRes.email;
          if (aiRes.usedAi) aiDraftsUsed++;
        }

        await saveDraft(readyLead, email, profile, batchName);
        repo.updateLead(readyLead.id, { status: "drafted" });
        draftsReady++;
      }
    }

    writeSitesIndex();

    const sample = refreshed[0];
    const noSiteCount = refreshed.filter((l) => l.group_type === "no_site").length;
    const weakSiteCount = refreshed.filter((l) => l.group_type === "weak_site").length;
    const decentSiteCount = refreshed.filter((l) => l.group_type === "decent_site").length;

    if (sample) {
      repo.recordRun({
        runKey: `${batchName}-${sample.niche}-${sample.city}`,
        niche: sample.niche,
        city: sample.city,
        country: sample.country,
        totalFound: opts.rawLeads.length,
        qualifiedCount: refreshed.length,
        noSiteCount,
        weakSiteCount,
        decentSiteCount,
        draftsReady,
        phoneOnlyCount: phoneOnly,
      });
    }

    return {
      totalFound: opts.rawLeads.length,
      qualified: refreshed.length,
      groups: { no_site: noSiteCount, weak_site: weakSiteCount, decent_site: decentSiteCount },
      draftsReady,
      aiDraftsUsed,
      phoneOnly,
      outboxDir: path.join("outbox", batchName),
    };
  } finally {
    db.close();
  }
}

/**
 * Full 1-click autonomous local prospecting run:
 * Maps discovery -> filter -> audit -> proofs -> local AI emails + call prep -> SQLite.
 */
export async function runFullProspecting(params: {
  niche: string;
  city: string;
  country: string;
  limit?: number;
  useLocalAi?: boolean;
  aiModel?: string;
  onProgress?: (msg: string) => void;
}): Promise<PipelineRunSummary> {
  const log = params.onProgress ?? (() => {});
  const batchName = `${todayIso()}-${slugify(params.niche)}-${slugify(params.city)}`;
  const rawLeads = await discoverLeadsFromMaps({
    niche: params.niche,
    city: params.city,
    country: params.country,
    limit: params.limit ?? 15,
    onProgress: log,
  });

  const runDir = path.join(RUNS_DIR, batchName);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, "raw-leads.json"), JSON.stringify(rawLeads, null, 2), "utf-8");

  return runLeadPipeline({
    rawLeads,
    batchName,
    useLocalAi: params.useLocalAi ?? true,
    aiModel: params.aiModel,
    onProgress: log,
  });
}
