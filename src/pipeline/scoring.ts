import type { AuditCheckResult, LeadGroup, LeadRecord } from "../types.js";

/**
 * Computes a 0-100 "Hot Buyer Opportunity Score" so Lallo prioritizes the
 * highest-ROI leads first:
 *  - Strong local reputation (high rating + active reviews) = proven budget & demand
 *  - No website or weak website = obvious, urgent pain point
 *  - Published email available = instant multi-channel (email + phone) reach
 */
export function computeOpportunityScore(
  lead: Pick<LeadRecord, "rating" | "review_count" | "email" | "phone" | "group_type">,
  audit?: Partial<AuditCheckResult> | null
): number {
  let score = 40;

  // Situation urgency
  if (lead.group_type === "no_site") score += 28;
  else if (lead.group_type === "weak_site") score += 24;
  else score += 10;

  // Proven local business demand (reviews + rating)
  const reviews = lead.review_count ?? 0;
  if (reviews >= 50) score += 14;
  else if (reviews >= 15) score += 10;
  else if (reviews >= 5) score += 5;

  if ((lead.rating ?? 0) >= 4.7) score += 8;
  else if ((lead.rating ?? 0) >= 4.3) score += 4;

  // Reachability
  if (lead.email) score += 8;
  if (lead.phone) score += 4;

  // Concrete website pain points
  const fails = audit?.failedChecks?.length ?? 0;
  if (fails >= 3) score += 6;
  else if (fails >= 2) score += 3;

  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Estimates a local 0-100 mobile performance score from real Playwright timing
 * whenever Google's public PageSpeed API is rate-limited (HTTP 429).
 */
export function estimateLocalMobileScore(loadTimeMs: number | null, hasHttps: boolean, isMobileFriendly: boolean, hasBrokenAssets: boolean): number {
  let score = 92;
  if (loadTimeMs !== null) {
    if (loadTimeMs > 8000) score -= 50;
    else if (loadTimeMs > 5000) score -= 35;
    else if (loadTimeMs > 3000) score -= 18;
    else if (loadTimeMs > 1800) score -= 8;
  }
  if (!hasHttps) score -= 15;
  if (!isMobileFriendly) score -= 22;
  if (hasBrokenAssets) score -= 12;
  return Math.max(12, Math.min(98, score));
}

export function groupLabel(group: LeadGroup): string {
  if (group === "no_site") return "No Site";
  if (group === "weak_site") return "Weak Site";
  return "Decent Site";
}
