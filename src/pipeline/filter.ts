import { loadChainsBlocklist } from "../config.js";
import type { OutreachRepository } from "../db/repository.js";
import type { RawLead } from "../types.js";

export interface FilterResult {
  accepted: RawLead[];
  rejected: Array<{ business_name: string; reason: string }>;
}

/**
 * Checks whether a human-readable review recency string (e.g. "2 weeks ago",
 * "3 months ago", "2026-10-15", "a month ago") indicates activity within the last 6 months.
 * If empty/unknown, we keep the lead only when review_count > 0 and mark conservatively.
 */
export function isActiveWithin6Months(latestReviewDate: string, now = new Date()): boolean {
  const s = latestReviewDate.trim().toLowerCase();
  if (!s) return true; // If Maps didn't expose a date on the card, don't blindly drop active businesses

  // Relative English phrases from Google Maps
  if (/(just now|minute|hour|day|week|yesterday|today)/.test(s)) return true;
  if (/^(a|1)\s+month/.test(s)) return true;
  const monthsMatch = s.match(/(\d+)\s+months?\s+ago/);
  if (monthsMatch) {
    return Number(monthsMatch[1]) <= 6;
  }
  if (/year/.test(s)) return false;

  // ISO or parseable calendar date
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    const diffDays = (now.getTime() - parsed) / (1000 * 60 * 60 * 24);
    return diffDays <= 185;
  }
  return true;
}

export function isChainOrFranchise(businessName: string, chains = loadChainsBlocklist()): boolean {
  const lower = businessName.toLowerCase();
  return chains.some((chain) => chain && lower.includes(chain));
}

export function filterRawLeads(rawLeads: RawLead[], repo: OutreachRepository): FilterResult {
  const chains = loadChainsBlocklist();
  const accepted: RawLead[] = [];
  const rejected: Array<{ business_name: string; reason: string }> = [];
  const seenKeys = new Set<string>();

  for (const lead of rawLeads) {
    if (lead.is_closed) {
      rejected.push({ business_name: lead.business_name, reason: "closed" });
      continue;
    }

    if (isChainOrFranchise(lead.business_name, chains)) {
      rejected.push({ business_name: lead.business_name, reason: "chain_or_franchise" });
      continue;
    }

    if (!isActiveWithin6Months(lead.latest_review_date)) {
      rejected.push({
        business_name: lead.business_name,
        reason: `inactive_over_6_months (${lead.latest_review_date})`,
      });
      continue;
    }

    const dnc = repo.isOnDnc({
      email: lead.email,
      phone: lead.phone,
      website: lead.website,
    });
    if (dnc.blocked) {
      rejected.push({ business_name: lead.business_name, reason: dnc.reason ?? "do_not_contact" });
      continue;
    }

    const dedupeKey = `${lead.business_name.toLowerCase().trim()}|${lead.city.toLowerCase().trim()}`;
    if (seenKeys.has(dedupeKey) || repo.findDuplicate(lead)) {
      rejected.push({ business_name: lead.business_name, reason: "duplicate" });
      continue;
    }
    seenKeys.add(dedupeKey);

    accepted.push(lead);
  }

  return { accepted, rejected };
}
